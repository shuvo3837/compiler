import { PROCESS_LIMITS } from '../../config/compilerConfig.js'
import { runTool } from '../../utils/processRunner.js'
import { phaseResult, unavailablePhase } from '../phaseResult.js'
import {
  formatApproximateJavaTokens,
  formatTokens,
  isClangWhitespace,
  javaTokenType,
  parseClangTokens,
} from './tokenFormatter.js'

const MAX_JAVA_TOKENS = 8_000
const CLANG_LEXICAL_ERROR = /(?:stray .* in program|invalid preprocessing directive|missing terminating|unterminated|invalid digit|invalid suffix|invalid universal character)/i

export async function analyzeNativeLexically({ language, compiler, frontend, workspace, filename, frontendAvailable }) {
  if (!frontendAvailable) {
    return unavailablePhase({
      phaseId: 'lexical_analysis',
      language,
      tool: frontend,
      summary: 'A standalone lexer is unavailable.',
      reason: `${frontend} is not installed at a supported version in the selected toolchain image.`,
    })
  }

  let result
  try {
    result = await runTool(frontend, [
      '-x', language === 'cpp' ? 'c++' : 'c',
      '-std=' + (language === 'cpp' ? 'c++20' : 'c17'),
      '-fno-color-diagnostics',
      '-fsyntax-only',
      '-Xclang', '-dump-raw-tokens',
      `/workspace/source/${filename}`,
    ], workspace.rootPath, { timeoutMs: PROCESS_LIMITS.analysisTimeoutMs })
  } catch (error) {
    return phaseResult({
      phaseId: 'lexical_analysis',
      language,
      status: 'failed',
      tool: `${frontend} raw lexer`,
      summary: 'The compiler lexer could not finish within the analysis limits.',
      data: { errorCode: error.code || 'LEXER_FAILED' },
      errors: [error.message],
    })
  }
  const raw = `${result.stdout}${result.stderr}`
  const rawTokens = parseClangTokens(raw)
  const tokens = rawTokens.filter((token) => !isClangWhitespace(token))
  const whitespaceRuns = rawTokens.length - tokens.length
  const lexicalErrors = raw.split(/\r?\n/)
    .filter((line) => /error:/i.test(line) && CLANG_LEXICAL_ERROR.test(line))
  lexicalErrors.push(...tokens
    .filter((token) => token.type === 'unknown')
    .map((token) => `Unknown compiler lexer token ${JSON.stringify(token.lexeme)} at ${token.line}:${token.column}.`))
  const status = lexicalErrors.length ? 'failed' : tokens.length ? 'completed' : 'not_available'

  return phaseResult({
    phaseId: 'lexical_analysis',
    language,
    status,
    tool: `${frontend} raw lexer (-Xclang -dump-raw-tokens)`,
    summary: status === 'completed'
      ? `Extracted ${tokens.length} compiler lexer tokens (${whitespaceRuns} whitespace runs omitted).`
      : status === 'failed'
        ? 'The compiler lexer reported lexical errors.'
        : 'The compiler did not emit a recognizable raw-token stream.',
    data: {
      tokenCount: tokens.length,
      whitespaceRunsOmitted: whitespaceRuns,
      tokens,
      compiler: result.exitCode === 0 ? compiler : frontend,
      rawDiagnostics: lexicalErrors,
    },
    errors: lexicalErrors,
    warnings: [],
    outputText: tokens.length ? formatTokens(tokens) : '',
  })
}

export function analyzeJavaLexically(sourceCode) {
  const { tokens, errors, truncated } = tokenizeJavaEducationally(sourceCode)
  const status = errors.length || truncated ? 'failed' : 'completed'
  return phaseResult({
    phaseId: 'lexical_analysis',
    language: 'java',
    status,
    tool: 'backend educational Java tokenizer (approximate; not javac lexer output)',
    summary: truncated
      ? `Token output was capped at ${MAX_JAVA_TOKENS} tokens; analysis is incomplete.`
      : errors.length
        ? 'Approximate tokenization found lexical issues; javac remains authoritative.'
        : `Produced ${tokens.length} approximate educational tokens; this is not javac token output.`,
    data: {
      approximate: true,
      tokenCount: tokens.length,
      tokens,
      columnUnit: 'JavaScript UTF-16 code units; approximate for supplementary Unicode characters.',
    },
    errors,
    warnings: [{
      message: 'This educational tokenizer does not implement all Java Unicode-escape and text-block rules. javac diagnostics are authoritative.',
    }],
    outputText: formatApproximateJavaTokens(tokens),
  })
}

function tokenizeJavaEducationally(source) {
  const tokens = []
  const errors = []
  let index = 0
  let line = 1
  let column = 1
  let truncated = false

  const advance = () => {
    const character = source[index]
    index += 1
    if (character === '\n') {
      line += 1
      column = 1
    } else {
      column += 1
    }
    return character
  }
  const addToken = (lexeme, startLine, startColumn, type = javaTokenType(lexeme)) => {
    if (tokens.length >= MAX_JAVA_TOKENS) {
      truncated = true
      return
    }
    tokens.push({ type, lexeme, line: startLine, column: startColumn })
  }

  while (index < source.length && !truncated) {
    const current = source[index]
    if (/\s/.test(current)) {
      advance()
      continue
    }

    const startLine = line
    const startColumn = column
    if (source.startsWith('//', index)) {
      while (index < source.length && source[index] !== '\n') advance()
      continue
    }
    if (source.startsWith('/*', index)) {
      advance()
      advance()
      let closed = false
      while (index < source.length) {
        if (source.startsWith('*/', index)) {
          advance()
          advance()
          closed = true
          break
        }
        advance()
      }
      if (!closed) errors.push({ message: 'Unterminated block comment.', line: startLine, column: startColumn })
      continue
    }

    if (source.startsWith('"""', index)) {
      advance()
      advance()
      advance()
      let value = '"""'
      let closed = false
      while (index < source.length) {
        if (source.startsWith('"""', index)) {
          value += '"""'
          advance()
          advance()
          advance()
          closed = true
          break
        }
        value += advance()
      }
      if (!closed) errors.push({ message: 'Unterminated Java text block (approximate check).', line: startLine, column: startColumn })
      addToken(value, startLine, startColumn, 'text_block')
      continue
    }

    if (current === '"' || current === "'") {
      const quote = current
      let value = advance()
      let closed = false
      while (index < source.length && source[index] !== '\n') {
        const character = advance()
        value += character
        if (character === '\\' && index < source.length) {
          value += advance()
        } else if (character === quote) {
          closed = true
          break
        }
      }
      if (!closed) errors.push({ message: 'Unterminated string or character literal.', line: startLine, column: startColumn })
      addToken(value, startLine, startColumn, quote === '"' ? 'string_literal' : 'character_literal')
      continue
    }

    if (/[\p{L}_$]/u.test(current)) {
      let value = advance()
      while (index < source.length && /[\p{L}\p{N}_$]/u.test(source[index])) value += advance()
      addToken(value, startLine, startColumn)
      continue
    }
    if (/\d/.test(current)) {
      let value = advance()
      while (index < source.length && /[A-Za-z0-9_.]/.test(source[index])) value += advance()
      addToken(value, startLine, startColumn, 'numeric_literal')
      continue
    }

    const operator = JAVA_OPERATORS.find((candidate) => source.startsWith(candidate, index))
    if (operator) {
      for (let count = 0; count < operator.length; count += 1) advance()
      addToken(operator, startLine, startColumn)
      continue
    }
    if ('()[]{};,.:@'.includes(current)) {
      addToken(advance(), startLine, startColumn, 'separator')
      continue
    }
    if ('+-*/%&|^!~=<>?'.includes(current)) {
      addToken(advance(), startLine, startColumn, 'operator')
      continue
    }
    errors.push({
      message: `Unrecognized character ${JSON.stringify(current)} in approximate tokenizer.`,
      line,
      column,
    })
    advance()
  }
  return { tokens, errors, truncated }
}

const JAVA_OPERATORS = [
  '>>>=', '<<=', '>>=', '...', '>>>', '::', '->', '++', '--', '&&', '||',
  '==', '!=', '<=', '>=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=',
  '<<', '>>',
]
