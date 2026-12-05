// One `clang -Xclang -dump-raw-tokens` entry:
//   <kind> '<lexeme>'<TAB>[ optional flags such as [StartOfLine]]<TAB>Loc=<file:line:col>
// The flags are often absent, and the lexeme may contain newlines (block
// comments, whitespace runs, line splices), so an entry ends only at a
// `Loc=<...>` that closes its line.
const CLANG_TOKEN = /(?:^|\r?\n)([A-Za-z_][A-Za-z_0-9]*) '([\s\S]*?)'[ \t]+(?:\[[^\]\r\n]*\][ \t]*)*Loc=<[^<>\r\n]*:(\d+):(\d+)>(?=\r?\n|$)/g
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
    tokens.push({
      type: match[1],
      lexeme: match[2],
      line: Number(match[3]),
      column: Number(match[4]),
    })
  }
  return tokens
}

// In raw mode Clang keeps whitespace and reports each run as an `unknown`
// token. Those are not lexical errors; an `unknown` token with visible
// characters (for example a stray `@`) is.
export function isClangWhitespace(token) {
  return token.type === 'unknown' && /^\s+$/.test(token.lexeme)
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
