import './support/localTestEnv.js'
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createApp } from '../server.js'
import { detectLanguage } from '../services/languageDetector.js'
import { compileAndRun } from '../services/executionService.js'
import { analyzeJava } from '../compiler-analysis/adapters/javaAdapter.js'
import { analyzeJavaLexically } from '../compiler-analysis/lexical/lexicalAnalyzer.js'
import { formatTokens, isClangWhitespace, parseClangTokens } from '../compiler-analysis/lexical/tokenFormatter.js'
import {
  formatGccDiagnostics,
  formatJavacDiagnostics,
  isNativeSyntaxDiagnostic,
} from '../compiler-analysis/semantic/diagnosticFormatter.js'
import { extractClangAst } from '../compiler-analysis/syntax/astExtractor.js'
import { MINIMUM_TOOL_VERSIONS } from '../config/compilerConfig.js'
import { DEFAULT_CORS_ORIGINS, environment, parseCorsOrigins, parseTrustProxy } from '../config/environment.js'
import { parseMajorVersion } from '../services/toolchainService.js'

let server
let baseUrl
let health

before(async () => {
  server = createApp().listen(0, '127.0.0.1')
  await new Promise((resolve, reject) => {
    server.once('listening', resolve)
    server.once('error', reject)
  })
  baseUrl = `http://127.0.0.1:${server.address().port}`
  health = await (await fetch(`${baseUrl}/api/health`)).json()
})

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve))
})

test('detects supported languages only from the filename extension', () => {
  assert.equal(detectLanguage('hello.c').id, 'c')
  assert.equal(detectLanguage('hello.CPP').id, 'cpp')
  assert.equal(detectLanguage('hello.cc').compiler, 'g++')
  assert.equal(detectLanguage('Main.java').id, 'java')
  assert.equal(detectLanguage('Main.py'), null)
})

test('a failed compilation never invokes the execution engine', async () => {
  let executed = false
  const result = await compileAndRun({
    workspace: {},
    filename: 'bad.c',
    language: { id: 'c' },
  }, {
    compile: async () => ({
      success: false,
      compilationStatus: 'failed',
      compilationErrors: 'syntax error',
      logs: 'syntax error',
    }),
    engineFor: () => ({
      run: async () => {
        executed = true
        throw new Error('must not execute')
      },
    }),
  })
  assert.equal(executed, false)
  assert.equal(result.executionStatus, 'not_run')
  assert.equal(result.exitCode, null)
})

test('Clang token formatting preserves actual compiler lexemes and locations', () => {
  const raw = [
    "raw_identifier 'main' [StartOfLine] Loc=</workspace/source/main.c:4:2>",
    "char_constant ''x'' [LeadingSpace] Loc=</workspace/source/main.c:4:7>",
    "string_literal '\"first\nsecond\"' [StartOfLine] [LeadingSpace] Loc=</workspace/source/main.c:5:1>",
  ].join('\n')
  const tokens = parseClangTokens(raw)
  assert.deepEqual(tokens, [
    { type: 'raw_identifier', lexeme: 'main', line: 4, column: 2 },
    { type: 'char_constant', lexeme: "'x'", line: 4, column: 7 },
    { type: 'string_literal', lexeme: '"first\nsecond"', line: 5, column: 1 },
  ])
  assert.match(formatTokens(tokens), /4\t2\traw_identifier\t"main"/)
})

test('Clang raw tokens parse without flags, keep multi-line lexemes, and separate whitespace', () => {
  // Captured from clang 14 `-Xclang -dump-raw-tokens` (Debian bookworm toolchain image).
  const raw = [
    "comment '/* multi\n   line */'\t [StartOfLine]\tLoc=</w/edge.c:1:1>",
    "unknown '\n'\t\tLoc=</w/edge.c:2:11>",
    "raw_identifier 'int'\t [StartOfLine]\tLoc=</w/edge.c:4:1>",
    "unknown ' '\t\tLoc=</w/edge.c:4:4>",
    "l_paren '('\t\tLoc=</w/edge.c:4:9>",
    "string_literal '\"a b\"'\t\tLoc=</w/edge.c:6:13>",
    "unknown '\n  '\t\tLoc=</w/edge.c:6:19>",
    "unknown '@'\t\tLoc=</w/edge.c:7:13>",
  ].join('\n')
  const tokens = parseClangTokens(raw)
  assert.deepEqual(tokens.map((token) => [token.type, token.lexeme, token.line, token.column]), [
    ['comment', '/* multi\n   line */', 1, 1],
    ['unknown', '\n', 2, 11],
    ['raw_identifier', 'int', 4, 1],
    ['unknown', ' ', 4, 4],
    ['l_paren', '(', 4, 9],
    ['string_literal', '"a b"', 6, 13],
    ['unknown', '\n  ', 6, 19],
    ['unknown', '@', 7, 13],
  ])
  assert.deepEqual(tokens.filter(isClangWhitespace).map((token) => token.column), [11, 4, 19])
  assert.equal(isClangWhitespace({ type: 'unknown', lexeme: '@' }), false)
})

test('Java lexer is explicitly approximate and reports lexical failures', async () => {
  const valid = analyzeJavaLexically('class Main { String value = "ok"; }')
  assert.equal(valid.status, 'completed')
  assert.equal(valid.data.approximate, true)
  assert.match(valid.tool, /approximate/)
  assert.ok(valid.data.tokens.some((token) => token.type === 'keyword' && token.lexeme === 'class'))

  const invalid = analyzeJavaLexically('class Main { String value = "unterminated; }')
  assert.equal(invalid.status, 'failed')
  assert.match(invalid.errors[0].message, /Unterminated/)
})

test('lexical failure skips all dependent Java analysis phases', async () => {
  const phases = await analyzeJava({
    workspace: {},
    filename: 'Broken.java',
    sourceCode: 'class Broken { String text = "unterminated; }',
  })
  assert.equal(phases.length, 6)
  assert.equal(phases[0].status, 'failed')
  assert.ok(phases.slice(1).every((phase) => phase.status === 'not_available'))
  assert.equal(phases[1].data.reason, 'Approximate lexical analysis found errors.')
})

test('compiler diagnostics remain structured and syntax classification is conservative', () => {
  const gcc = formatGccDiagnostics(JSON.stringify([{
    kind: 'error',
    message: 'use of undeclared identifier',
    locations: [{ caret: { start: { line: 3, column: 8 } } }],
  }]))
  assert.equal(gcc.errors[0].line, 3)
  assert.equal(isNativeSyntaxDiagnostic(gcc.errors[0]), false)
  assert.equal(isNativeSyntaxDiagnostic({ message: "expected ';' before '}'" }), true)

  const javac = formatJavacDiagnostics('Main.java:2:12: compiler.err.cant.resolve.location: variable missing')
  assert.equal(javac.errors[0].diagnosticCode, 'compiler.err.cant.resolve.location')
  assert.equal(javac.errors[0].line, 2)
})

test('toolchain versions are checked against minimum supported majors', () => {
  assert.equal(parseMajorVersion('gcc (Debian 12.2.0-14) 12.2.0'), 12)
  assert.equal(parseMajorVersion('javac 17.0.17'), 17)
  assert.equal(parseMajorVersion('version not reported'), null)
  assert.equal(MINIMUM_TOOL_VERSIONS.gcc, 9)
  assert.equal(MINIMUM_TOOL_VERSIONS.gpp, 10)
})

test('AST extraction distinguishes complete and declaration-filtered output', () => {
  const complete = extractClangAst('TranslationUnitDecl 0x1\n  FunctionDecl 0x2 main')
  assert.equal(complete.available, true)
  assert.equal(complete.kind, 'Clang compiler AST dump')
  const filtered = extractClangAst('FunctionDecl 0x2 main\n  CompoundStmt 0x3', { filtered: true })
  assert.equal(filtered.available, true)
  assert.equal(filtered.kind, 'Clang declaration-filtered AST dump')
  assert.equal(extractClangAst('FunctionDecl 0x2 main').available, false)
})

test('health reports backend status and toolchain availability', async () => {
  const response = await fetch(`${baseUrl}/api/health`)
  assert.equal(response.status, 200)
  const body = await response.json()
  assert.equal(body.backendStatus, 'online')
  assert.equal(typeof body.compilerAvailability.gcc, 'boolean')
  assert.equal(typeof body.compilerAvailability.clang, 'boolean')
  assert.equal(typeof body.compilerSupport.gcc, 'boolean')
  assert.equal(typeof body.javaCompilerAvailable, 'boolean')
  assert.ok(Object.hasOwn(body, 'gccVersion'))
  assert.ok(Object.hasOwn(body, 'gppVersion'))
  assert.ok(Object.hasOwn(body, 'javaVersion'))
})

test('CORS defaults accept both loopback names for the frontend dev and preview servers', () => {
  for (const origin of ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:4173', 'http://127.0.0.1:4173']) {
    assert.ok(DEFAULT_CORS_ORIGINS.includes(origin), origin)
  }
  assert.deepEqual(parseCorsOrigins(''), [...DEFAULT_CORS_ORIGINS])
  assert.deepEqual(parseCorsOrigins(' http://a.test/ , ,http://b.test '), ['http://a.test', 'http://b.test'])
})

test('TRUST_PROXY is off by default and refuses the unsafe "true" value', () => {
  assert.equal(parseTrustProxy(undefined), false)
  assert.equal(parseTrustProxy(''), false)
  assert.equal(parseTrustProxy('false'), false)
  assert.equal(parseTrustProxy(' loopback '), 'loopback')
  assert.equal(parseTrustProxy('1'), 1)
  assert.throws(() => parseTrustProxy('true'), /loopback/)
})

test('configured frontend origins pass CORS preflight and unknown origins are refused', async () => {
  for (const origin of environment.corsOrigins) {
    const response = await fetch(`${baseUrl}/api/run`, { method: 'OPTIONS', headers: { origin } })
    assert.equal(response.status, 204, origin)
    assert.equal(response.headers.get('access-control-allow-origin'), origin)
  }
  const refused = await fetch(`${baseUrl}/api/health`, { headers: { origin: 'http://evil.example' } })
  assert.equal(refused.status, 403)
  assert.equal(refused.headers.get('access-control-allow-origin'), null)
})

test('valid programs compile and run when the isolated toolchain is installed', async (t) => {
  if (!health.sandboxAvailable || !health.compilerAvailability.gcc
    || !health.compilerAvailability.gpp || !health.javaCompilerAvailable) {
    t.skip('Docker daemon and the local GCC/G++/JDK image are required.')
    return
  }
  const examples = [
    { filename: 'hello.c', sourceCode: '#include <stdio.h>\nint main(void) { puts("ok"); }\n' },
    { filename: 'hello.cpp', sourceCode: '#include <iostream>\nint main() { std::cout << "ok\\n"; }\n' },
    { filename: 'Main.java', sourceCode: 'class Main { public static void main(String[] args) { System.out.println("ok"); } }\n' },
  ]
  for (const example of examples) {
    const response = await fetch(`${baseUrl}/api/run`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(example),
    })
    assert.equal(response.status, 200)
    const result = await response.json()
    assert.equal(result.compilationStatus, 'success', example.filename)
    assert.equal(result.executionStatus, 'success', example.filename)
    assert.equal(result.stdout.trim(), 'ok', example.filename)
  }
})

test('compile failures are not executed for each supported compiler', async (t) => {
  if (!health.sandboxAvailable || !health.compilerAvailability.gcc
    || !health.compilerAvailability.gpp || !health.javaCompilerAvailable) {
    t.skip('Docker daemon and the local GCC/G++/JDK image are required.')
    return
  }
  const examples = [
    { filename: 'broken.c', sourceCode: 'int main( { return 0; }' },
    { filename: 'broken.cpp', sourceCode: 'int main( { return 0; }' },
    { filename: 'Broken.java', sourceCode: 'class Broken { void main( }' },
  ]
  for (const example of examples) {
    const response = await fetch(`${baseUrl}/api/run`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(example),
    })
    assert.equal(response.status, 200)
    const result = await response.json()
    assert.equal(result.success, false, example.filename)
    assert.equal(result.compilationStatus, 'failed', example.filename)
    assert.equal(result.executionStatus, 'not_run', example.filename)
    assert.equal(result.exitCode, null, example.filename)
  }
})

test('compiler-step results describe available and unavailable toolchain phases', async (t) => {
  if (!health.sandboxAvailable || !health.compilerAvailability.gcc) {
    t.skip('Docker daemon and the local GCC image are required.')
    return
  }
  const response = await fetch(`${baseUrl}/api/compiler-steps`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      filename: 'hello.c',
      sourceCode: '#include <stdio.h>\nint main(void) { puts("ok"); }\n',
    }),
  })
  assert.equal(response.status, 200)
  const body = await response.json()
  assert.equal(body.phases.length, 6)
  assert.equal(body.phases[0].status, health.compilerAvailability.clang ? 'completed' : 'not_available')
  for (const phase of body.phases) {
    assert.ok(['completed', 'failed', 'not_available'].includes(phase.status))
    assert.ok(typeof phase.phase === 'string')
    assert.equal(typeof phase.available, 'boolean')
    if (phase.status === 'completed') assert.ok(phase.tool)
    if (phase.outputFile) assert.ok(phase.outputFile.downloadUrl)
  }
  // With the full toolchain every stage completes, and every artifact can be downloaded
  // (local workspaces sit in backend/.workspaces, a dot-folder).
  if (health.compilerAvailability.clang) {
    assert.deepEqual(body.phases.map((phase) => phase.status), Array(6).fill('completed'))
  }
  const urls = body.phases.flatMap((phase) => [...(phase.outputs || []), ...(phase.artifacts || [])])
    .map((item) => item.downloadUrl).filter(Boolean)
  assert.ok(urls.length > 0)
  for (const url of urls) {
    const download = await fetch(`${baseUrl}${url}`)
    assert.equal(download.status, 200, url)
    assert.ok((await download.arrayBuffer()).byteLength > 0, url)
  }
  const missing = await fetch(`${baseUrl}/api/artifacts/${'0'.repeat(64)}`)
  assert.equal(missing.status, 404)
})

test('C and C++ analysis use their matching compiler and Clang frontend adapters', async (t) => {
  if (!health.sandboxAvailable || !health.compilerAvailability.gcc
    || !health.compilerAvailability.gpp) {
    t.skip('Docker daemon and the local GCC/G++ image are required.')
    return
  }
  const examples = [
    { filename: 'main.c', sourceCode: 'int main(void) { return 0; }\n', compiler: 'gcc' },
    { filename: 'main.cpp', sourceCode: 'int main() { return 0; }\n', compiler: 'g++' },
  ]
  for (const example of examples) {
    const response = await fetch(`${baseUrl}/api/compiler-steps`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(example),
    })
    assert.equal(response.status, 200)
    const body = await response.json()
    assert.equal(body.phases.length, 6)
    if (health.compilerAvailability.clang) {
      assert.equal(body.phases[0].status, 'completed')
      assert.match(body.phases[0].tool, /clang/)
    }
    assert.ok(body.phases[1].tool.includes(example.compiler))
  }
})

test('semantic compiler errors prevent dependent phase results', async (t) => {
  if (!health.sandboxAvailable || !health.compilerAvailability.gcc
    || !health.javaCompilerAvailable) {
    t.skip('Docker daemon and the local GCC/JDK image are required.')
    return
  }
  const examples = [
    { filename: 'bad.c', sourceCode: 'int main(void) { return missing; }\n' },
    { filename: 'Bad.java', sourceCode: 'class Bad { int value() { return missing; } }\n' },
  ]
  for (const example of examples) {
    const response = await fetch(`${baseUrl}/api/compiler-steps`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(example),
    })
    assert.equal(response.status, 200)
    const body = await response.json()
    assert.equal(body.phases[2].status, 'failed')
    assert.ok(body.phases.slice(3).every((phase) => phase.status === 'not_available'))
  }
})

test('compiler-step endpoint applies allowlisted optimization levels', async (t) => {
  if (!health.sandboxAvailable || !health.compilerAvailability.gcc) {
    t.skip('Docker daemon and the local GCC image are required.')
    return
  }
  for (const optimizationLevel of ['O0', 'O3']) {
    const response = await fetch(`${baseUrl}/api/compiler-steps`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        filename: 'opt.c',
        sourceCode: 'int square(int n) { return n * n; }\nint main(void) { return square(4); }\n',
        optimizationLevel,
      }),
    })
    assert.equal(response.status, 200)
    const body = await response.json()
    assert.equal(body.optimizationLevel, optimizationLevel)
    assert.equal(body.phases[4].data.optimizationLevel, optimizationLevel)
  }
})

test('Java compiler steps expose javac bytecode rather than claiming native code', async (t) => {
  if (!health.sandboxAvailable || !health.javaCompilerAvailable) {
    t.skip('Docker daemon and the local JDK image are required.')
    return
  }
  const response = await fetch(`${baseUrl}/api/compiler-steps`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      filename: 'Main.java',
      sourceCode: 'class Main { public static void main(String[] args) { System.out.println("ok"); } }\n',
    }),
  })
  assert.equal(response.status, 200)
  const body = await response.json()
  assert.equal(body.phases.length, 6)
  assert.equal(body.optimizationLevel, null)
  assert.equal(body.phases[0].data.approximate, true)
  assert.equal(body.phases[3].data.representation, 'JVM class-file bytecode')
  assert.equal(body.phases[4].status, 'not_available')
  assert.equal(body.phases[5].data.nativeMachineCode, false)
  assert.ok(body.phases[5].artifacts.some((artifact) => artifact.type === 'java-bytecode'))
})

test('runtime timeout is returned as a bounded API error', async (t) => {
  if (!health.sandboxAvailable || !health.compilerAvailability.gcc) {
    t.skip('Docker daemon and the local GCC image are required.')
    return
  }
  const response = await fetch(`${baseUrl}/api/run`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      filename: 'loop.c',
      sourceCode: 'int main(void) { for (;;) {} }\n',
    }),
  })
  assert.equal(response.status, 504)
  assert.equal((await response.json()).error.code, 'EXECUTION_TIMEOUT')
})

test('nonzero program exits and output limits are reported accurately', async (t) => {
  if (!health.sandboxAvailable || !health.compilerAvailability.gcc) {
    t.skip('Docker daemon and the local GCC image are required.')
    return
  }
  const failure = await fetch(`${baseUrl}/api/run`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ filename: 'exit.c', sourceCode: 'int main(void) { return 7; }\n' }),
  })
  assert.equal(failure.status, 200)
  const failureResult = await failure.json()
  assert.equal(failureResult.executionStatus, 'failed')
  assert.equal(failureResult.exitCode, 7)

  const outputLimit = await fetch(`${baseUrl}/api/run`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      filename: 'output.c',
      sourceCode: '#include <stdio.h>\nint main(void) { for (int i = 0; i < 2000000; ++i) putchar(120); }\n',
    }),
  })
  assert.equal(outputLimit.status, 413)
  assert.equal((await outputLimit.json()).error.code, 'OUTPUT_LIMIT_EXCEEDED')
})

test('compile rejects unsupported extensions and empty sources', async () => {
  const unsupported = await fetch(`${baseUrl}/api/compile`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ filename: 'bad.py', sourceCode: 'print(1)' }),
  })
  assert.equal(unsupported.status, 400)
  assert.equal((await unsupported.json()).error.code, 'UNSUPPORTED_EXTENSION')

  const empty = await fetch(`${baseUrl}/api/run`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ filename: 'main.c', sourceCode: '  ' }),
  })
  assert.equal(empty.status, 400)
  assert.equal((await empty.json()).error.code, 'EMPTY_SOURCE')
})

test('invalid path-like filenames are rejected before compiler dispatch', async () => {
  const response = await fetch(`${baseUrl}/api/compile`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ filename: '..\\outside.c', sourceCode: 'int main(void) { return 0; }' }),
  })
  assert.equal(response.status, 400)
  assert.equal((await response.json()).error.code, 'INVALID_FILENAME')
})

test('unlisted optimization flags are rejected by request validation', async () => {
  const response = await fetch(`${baseUrl}/api/compiler-steps`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      filename: 'main.c',
      sourceCode: 'int main(void) { return 0; }',
      optimizationLevel: '-fplugin=arbitrary',
    }),
  })
  assert.equal(response.status, 400)
  assert.equal((await response.json()).error.code, 'INVALID_OPTIMIZATION_LEVEL')
})

test('optimization settings are rejected outside the compiler-steps endpoint', async () => {
  const response = await fetch(`${baseUrl}/api/compile`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      filename: 'main.c',
      sourceCode: 'int main(void) { return 0; }',
      optimizationLevel: 'O3',
    }),
  })
  assert.equal(response.status, 400)
  assert.equal((await response.json()).error.code, 'INVALID_OPTIMIZATION_LEVEL')
})

test('valid source fails closed when its compiler sandbox is unavailable', async (t) => {
  if (health.sandboxAvailable && health.compilerAvailability.gcc) {
    t.skip('GCC sandbox is available.')
    return
  }
  const response = await fetch(`${baseUrl}/api/compile`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      filename: 'hello.c',
      sourceCode: '#include <stdio.h>\nint main(void) { puts("ok"); }\n',
    }),
  })
  assert.equal(response.status, 503)
  assert.equal((await response.json()).error.code, 'COMPILER_UNAVAILABLE')
})
