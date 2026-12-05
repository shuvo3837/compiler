const CLANG_TOKEN = /(?:^|\r?\n)([A-Za-z_][A-Za-z_0-9]*)\s+([\s\S]*?)\s+(?:\[[^\r\n]*?\]\s+)+Loc=<[^<>]*?:(\d+):(\d+)>/g
const JAVA_KEYWORDS = new Set([
  'abstract', 'assert', 'boolean', 'break', 'byte', 'case', 'catch', 'char', 'class',
  'const', 'continue', 'default', 'do', 'double', 'else', 'enum', 'extends', 'final',
  'finally', 'float', 'for', 'goto', 'if', 'implements', 'import', 'instanceof', 'int',
  'interface', 'long', 'native', 'new', 'package', 'private', 'protected', 'public',
  'return', 'short', 'static', 'strictfp', 'super', 'switch', 'synchronized', 'this',
  'throw', 'throws', 'transient', 'try', 'void', 'volatile', 'while', 'true', 'false',
  'null', 'var', 'yield', 'record', 'sealed', 'permits', 'non-sealed', 'module',
  'open', 'opens', 'exports', 'requires', 'transitive', 'to', 'uses', 'provides',
  'with', 'when',
])

export function parseClangTokens(rawOutput) {
  const tokens = []
  for (const match of rawOutput.matchAll(CLANG_TOKEN)) {
    const encodedLexeme = match[2]
    tokens.push({
      type: match[1],
      lexeme: encodedLexeme.startsWith("'") && encodedLexeme.endsWith("'")
        ? encodedLexeme.slice(1, -1) : encodedLexeme,
      line: Number(match[3]),
      column: Number(match[4]),
    })
  }
  return tokens
}

export function formatTokens(tokens) {
  return [
    'Line\tColumn\tToken type\tLexeme',
    ...tokens.map((token) => `${token.line}\t${token.column}\t${token.type}\t${JSON.stringify(token.lexeme)}`),
  ].join('\n')
}

export function formatApproximateJavaTokens(tokens) {
  return [
    'Line\tColumn\tToken type\tLexeme',
    ...tokens.map((token) => `${token.line}\t${token.column}\t${token.type}\t${JSON.stringify(token.lexeme)}`),
  ].join('\n')
}

export function javaTokenType(lexeme) {
  if (JAVA_KEYWORDS.has(lexeme)) return 'keyword'
  if (/^[\p{L}_$]/u.test(lexeme)) return 'identifier'
  if (/^[\d]/.test(lexeme)) return 'numeric_literal'
  if (lexeme.startsWith('"') || lexeme.startsWith("'")) return 'literal'
  if (/^[()[\]{};,.:@]$/.test(lexeme)) return 'separator'
  return 'operator'
}
