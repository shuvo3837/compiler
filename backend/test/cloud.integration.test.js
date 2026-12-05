// The real HTTP server in its cloud configuration (production, Judge0 provider),
// talking to a mock Judge0 over HTTP. Runs in its own process (node --test),
// so the environment below applies only to this file.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createMockJudge0, MOCK_JUDGE0_KEY } from './support/mockJudge0.js'

const FRONTEND = 'https://unicompiler-test.vercel.app'
let api
let mock
let backend
let compilerReady = false

before(async () => {
  mock = createMockJudge0()
  await new Promise((resolve) => mock.server.listen(0, '127.0.0.1', resolve))
  Object.assign(process.env, {
    NODE_ENV: 'production',
    EXECUTION_PROVIDER: 'judge0',
    FRONTEND_URL: FRONTEND,
    CORS_ORIGINS: '',
    JUDGE0_API_URL: `http://127.0.0.1:${mock.server.address().port}`,
    JUDGE0_API_KEY: MOCK_JUDGE0_KEY,
    JUDGE0_POLL_INTERVAL_MS: '10',
    JUDGE0_DAILY_SUBMISSION_LIMIT: '0',
  })
  const { createApp } = await import('../server.js')
  backend = createApp().listen(0, '127.0.0.1')
  await new Promise((resolve) => backend.once('listening', resolve))
  api = `http://127.0.0.1:${backend.address().port}`
  // With Judge0, /api/run compiles locally first, so these tests need the compilers.
  const health = await (await fetch(`${api}/api/health`)).json()
  compilerReady = Boolean(health.sandboxAvailable && health.compilerAvailability.gcc
    && health.compilerAvailability.gpp && health.javaCompilerAvailable)
})

after(async () => {
  await new Promise((resolve) => backend?.close(resolve))
  await new Promise((resolve) => mock?.server.close(resolve))
})

const run = (body, origin = FRONTEND) => fetch(`${api}/api/run`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', origin },
  body: JSON.stringify(body),
})

test('production CORS allows only the configured frontend', async () => {
  const ok = await fetch(`${api}/api/run`, { method: 'OPTIONS', headers: { origin: FRONTEND } })
  assert.equal(ok.status, 204)
  assert.equal(ok.headers.get('access-control-allow-origin'), FRONTEND)
  for (const origin of ['http://localhost:5173', 'https://evil.example']) {
    const refused = await fetch(`${api}/api/health/live`, { headers: { origin } })
    assert.equal(refused.status, 403, origin)
  }
})

test('liveness and health report the cloud configuration without secrets', async () => {
  const live = await (await fetch(`${api}/api/health/live`)).json()
  assert.deepEqual(live, { status: 'ok', backendStatus: 'online' })
  const health = await fetch(`${api}/api/health`)
  const text = await health.text()
  assert.ok(!text.includes(MOCK_JUDGE0_KEY))
  const body = JSON.parse(text)
  assert.equal(body.executionProvider, 'judge0')
  assert.equal(body.executionConfigured, true)
  const execution = await (await fetch(`${api}/api/health/execution`)).json()
  assert.equal(execution.judge0.reachable, true)
  assert.equal(execution.judge0.languages.java.name, 'Java (OpenJDK 13.0.1)')
  assert.equal(execution.judge0.error, null)
})

const NEEDS_COMPILERS = 'Docker daemon and the local GCC/G++/JDK image are required (runs compile before Judge0).'

test('C, C++ and Java runs go to Judge0 with stdin', async (t) => {
  if (!compilerReady) { t.skip(NEEDS_COMPILERS); return }
  for (const [filename, sourceCode, expected] of [
    ['a.c', 'int main(void){return 0;}', 'language 50'],
    ['a.cpp', 'int main(){}', 'language 54'],
    ['Main.java', 'public class Main { public static void main(String[] a){} }', 'language 62'],
    ['Hello.java', 'public class Hello { public static void main(String[] a){} }', 'multi-file'],
  ]) {
    const response = await run({ filename, sourceCode, stdin: '4 5\n' })
    assert.equal(response.status, 200, filename)
    const body = await response.json()
    assert.equal(body.executionProvider, 'judge0')
    assert.equal(body.executionStatus, 'success')
    assert.equal(body.output, `mock ${expected} stdin="4 5\\n"\n`)
    assert.equal(body.exitCode, 0)
  }
})

test('compile errors, runtime errors and timeouts reach the frontend contract', async (t) => {
  if (!compilerReady) { t.skip(NEEDS_COMPILERS); return }
  // A program that does not compile is reported from the local compiler and is never sent to Judge0.
  const sent = mock.received.length
  const compile = await (await run({ filename: 'a.c', sourceCode: 'int main(void) { return x; }' })).json()
  assert.equal(compile.success, false)
  assert.equal(compile.executionStatus, 'not_run')
  assert.match(compile.compilationErrors, /undeclared/)
  assert.equal(mock.received.length, sent)

  // Judge0 compile errors still reach the frontend (its compiler may differ from ours).
  const remote = await (await run({ filename: 'a.c', sourceCode: 'int main(void) { return 0; } /* MOCK_COMPILE_ERROR */' })).json()
  assert.equal(remote.success, false)
  assert.match(remote.compilationErrors, /mock compile error/)

  const crash = await (await run({ filename: 'a.c', sourceCode: 'int main(void) { return 0; } /* MOCK_CRASH */' })).json()
  assert.equal(crash.executionStatus, 'failed')
  assert.equal(crash.exitCode, 3)
  assert.equal(crash.executionErrors, 'mock crash\n')

  const timeout = await run({ filename: 'a.c', sourceCode: 'int main(void) { return 0; } /* MOCK_TIMEOUT */' })
  assert.equal(timeout.status, 504)
  assert.equal((await timeout.json()).error.code, 'EXECUTION_TIMEOUT')
})

test('request validation still runs before anything is sent to Judge0', async () => {
  const before = mock.received.length
  assert.equal((await run({ filename: '../x.c', sourceCode: 'x' })).status, 400)
  assert.equal((await run({ filename: 'x.py', sourceCode: 'x' })).status, 400)
  assert.equal((await run({ filename: 'x.c', sourceCode: 'x'.repeat(70 * 1024) })).status, 413)
  assert.equal(mock.received.length, before)
})
