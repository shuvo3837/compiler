// Unit tests for the Judge0 client and cloud configuration. Judge0 itself is
// replaced by an in-memory fake that follows the documented API shapes
// (https://ce.judge0.com/); these tests do not contact a real Judge0 service.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildEnvironment, parseCorsOrigins, parseJudge0Config } from '../config/environment.js'
import {
  buildJudge0Submission,
  checkJudge0Languages,
  javaEntryPoint,
  judge0Headers,
  mapJudge0Result,
  reserveDailySubmission,
  runOnJudge0,
} from '../services/judge0Service.js'
import { mapWorkspaceArgs } from '../utils/processRunner.js'
import { AppError } from '../utils/appError.js'

const C = { id: 'c', label: 'C' }
const CPP = { id: 'cpp', label: 'C++' }
const JAVA = { id: 'java', label: 'Java' }
const b64 = (text) => Buffer.from(text, 'utf8').toString('base64')
const unb64 = (text) => Buffer.from(text, 'base64').toString('utf8')
const config = (overrides = {}) => ({
  ...parseJudge0Config({ JUDGE0_API_URL: 'https://judge0.example.test', JUDGE0_API_KEY: 'secret-key-123' }),
  pollIntervalMs: 1,
  dailySubmissionLimit: 0,
  ...overrides,
})

function fakeJudge0(results, { status = 201, onCreate } = {}) {
  const calls = []
  let poll = 0
  const fetchImpl = async (url, init) => {
    calls.push({ url, init, body: init.body ? JSON.parse(init.body) : null })
    if (init.method === 'POST') {
      onCreate?.(JSON.parse(init.body))
      return new Response(JSON.stringify(status < 300 ? { token: 'abc-123' } : { error: 'nope' }), { status })
    }
    const result = results[Math.min(poll, results.length - 1)]
    poll += 1
    return new Response(JSON.stringify(result), { status: 200 })
  }
  return { fetchImpl, calls }
}

test('production CORS never falls back to localhost; FRONTEND_URL is merged and validated', () => {
  assert.deepEqual(parseCorsOrigins('', { production: true }), [])
  assert.deepEqual(parseCorsOrigins('', { frontendUrl: 'https://site.vercel.app/', production: true }), ['https://site.vercel.app'])
  assert.deepEqual(parseCorsOrigins('https://a.test,https://b.test', { frontendUrl: 'https://a.test' }), ['https://a.test', 'https://b.test'])
  assert.ok(parseCorsOrigins('', { production: false }).includes('http://localhost:5173'))
  assert.throws(() => parseCorsOrigins('https://site.vercel.app/compiler'), /bare origin/)
})

test('cloud environment: host, modes and Judge0 settings come from variables', () => {
  const env = buildEnvironment({
    NODE_ENV: 'production', HOST: '0.0.0.0', PORT: '8080', TOOLCHAIN_MODE: 'native', EXECUTION_PROVIDER: 'judge0',
    FRONTEND_URL: 'https://site.vercel.app', JUDGE0_API_URL: 'https://judge0-ce.p.rapidapi.com', JUDGE0_API_KEY: 'k',
  })
  assert.equal(env.host, '0.0.0.0')
  assert.equal(env.port, 8080)
  assert.equal(env.toolchainMode, 'native')
  assert.equal(env.executionProvider, 'judge0')
  assert.deepEqual(env.corsOrigins, ['https://site.vercel.app'])
  assert.equal(env.judge0.authHeader, 'X-RapidAPI-Key')
  assert.equal(env.judge0.rapidApiHost, 'judge0-ce.p.rapidapi.com')
  assert.equal(buildEnvironment({}).host, '127.0.0.1')
  assert.throws(() => buildEnvironment({ EXECUTION_PROVIDER: 'cloud' }), /EXECUTION_PROVIDER/)
  assert.throws(() => buildEnvironment({ JUDGE0_API_URL: 'ftp://x' }), /https/)
})

test('auth headers: self-hosted token, RapidAPI and Bearer forms', () => {
  assert.equal(judge0Headers(config())['X-Auth-Token'], 'secret-key-123')
  const rapid = judge0Headers(parseJudge0Config({ JUDGE0_API_URL: 'https://judge0-ce.p.rapidapi.com', JUDGE0_API_KEY: 'r' }))
  assert.equal(rapid['X-RapidAPI-Key'], 'r')
  assert.equal(rapid['X-RapidAPI-Host'], 'judge0-ce.p.rapidapi.com')
  const bearer = judge0Headers(parseJudge0Config({ JUDGE0_API_URL: 'https://x.test', JUDGE0_API_KEY: 't', JUDGE0_AUTH_HEADER: 'Authorization' }))
  assert.equal(bearer.authorization, 'Bearer t')
})

test('container paths map onto the real workspace only at path starts', () => {
  assert.deepEqual(
    mapWorkspaceArgs(['/workspace/source/a.c', '-fopt-info-optimized=/workspace/outputs/r.txt', '-o', '/workspace', '-I/usr/workspace/x'], '/tmp/w1'),
    ['/tmp/w1/source/a.c', '-fopt-info-optimized=/tmp/w1/outputs/r.txt', '-o', '/tmp/w1', '-I/usr/workspace/x'],
  )
})

test('C and C++ submissions are base64 single-file programs with limits', () => {
  const c = buildJudge0Submission({ filename: 'a.c', sourceCode: 'int main(){}', language: C, stdin: '5 7\n' }, config())
  assert.equal(c.language_id, 50)
  assert.equal(unb64(c.source_code), 'int main(){}')
  assert.equal(unb64(c.stdin), '5 7\n')
  assert.equal(c.cpu_time_limit, 5)
  assert.equal(c.memory_limit, 128000)
  assert.equal(buildJudge0Submission({ filename: 'a.cpp', sourceCode: 'x', language: CPP }, config()).language_id, 54)
})

test('Java: class Main uses the Java language; other classes become a multi-file program', () => {
  const main = buildJudge0Submission({ filename: 'Main.java', sourceCode: 'public class Main { }', language: JAVA }, config())
  assert.equal(main.language_id, 62)
  assert.equal(main.mode, 'single-file')

  const hello = buildJudge0Submission({ filename: 'Hello.java', sourceCode: '// public class Nope\npublic class Hello { }', language: JAVA }, config())
  assert.equal(hello.language_id, 89)
  assert.equal(hello.source_code, undefined)
  const zip = Buffer.from(hello.additional_files, 'base64')
  assert.equal(zip.readUInt32LE(0), 0x04034b50)
  const text = zip.toString('latin1')
  assert.match(text, /Hello\.java/)
  assert.match(text, /command -v javac [^\n]*\nexec "\$TOOL" -encoding UTF-8 -d \. Hello\.java\n/)
  assert.match(text, /command -v java [^\n]*\nexec "\$TOOL" -cp \. Hello\n/)

  assert.deepEqual(javaEntryPoint('package app.demo;\npublic final class Tool {}', 'Tool.java'),
    { className: 'Tool', packageName: 'app.demo', qualifiedName: 'app.demo.Tool' })
  assert.equal(javaEntryPoint('class Helper {}', 'Calculator.java').className, 'Calculator')
})

test('a successful run polls until finished and decodes output', async () => {
  const fake = fakeJudge0([
    { status: { id: 1, description: 'In Queue' } },
    { status: { id: 2, description: 'Processing' } },
    { status: { id: 3, description: 'Accepted' }, stdout: b64('Sum: 12\n'), stderr: null, exit_code: 0, time: '0.004', memory: 3200 },
  ])
  const result = await runOnJudge0({ filename: 'a.c', sourceCode: 'int main(){}', language: C, stdin: '5 7' }, { config: config(), fetchImpl: fake.fetchImpl })
  assert.equal(result.executionStatus, 'success')
  assert.equal(result.stdout, 'Sum: 12\n')
  assert.equal(result.exitCode, 0)
  assert.equal(result.memoryKb, 3200)
  assert.equal(result.executionProvider, 'judge0')
  assert.equal(fake.calls.length, 4)
  assert.match(fake.calls[0].url, /\/submissions\?base64_encoded=true&wait=false$/)
  assert.equal(fake.calls[0].init.headers['X-Auth-Token'], 'secret-key-123')
  assert.match(fake.calls[1].url, /\/submissions\/abc-123\?base64_encoded=true&fields=/)
})

test('compilation errors, runtime errors and timeouts map to the API contract', () => {
  const compile = mapJudge0Result({ status: { id: 6, description: 'Compilation Error' }, compile_output: b64('a.c:1: error: x') }, config())
  assert.equal(compile.compilationStatus, 'failed')
  assert.equal(compile.executionStatus, 'not_run')
  assert.match(compile.compilationErrors, /error: x/)

  const crash = mapJudge0Result({ status: { id: 11, description: 'Runtime Error (NZEC)' }, exit_code: 3, stderr: null, message: b64('Exited with error status 3') }, config())
  assert.equal(crash.executionStatus, 'failed')
  assert.equal(crash.exitCode, 3)
  assert.equal(crash.runtimeError, 'Runtime Error (NZEC)')
  assert.match(crash.stderr, /error status 3/)

  assert.throws(() => mapJudge0Result({ status: { id: 5, description: 'Time Limit Exceeded' } }, config()),
    (error) => error instanceof AppError && error.status === 504 && error.code === 'EXECUTION_TIMEOUT')
  assert.throws(() => mapJudge0Result({ status: { id: 13, description: 'Internal Error' } }, config()),
    (error) => error.status === 502)
  // Some Judge0 responses use status_id instead of status.
  assert.equal(mapJudge0Result({ status_id: 3, stdout: b64('ok'), exit_code: 0 }, config()).stdout, 'ok')
})

test('provider failures never expose the API key', async () => {
  for (const [status, code] of [[401, 'EXECUTION_PROVIDER_AUTH'], [429, 'EXECUTION_PROVIDER_RATE_LIMITED'], [503, 'EXECUTION_PROVIDER_BUSY'], [422, 'EXECUTION_PROVIDER_REJECTED']]) {
    const fake = fakeJudge0([], { status })
    await assert.rejects(
      runOnJudge0({ filename: 'a.c', sourceCode: 'x', language: C }, { config: config(), fetchImpl: fake.fetchImpl }),
      (error) => error.code === code && !JSON.stringify(error).includes('secret-key-123') && !error.message.includes('secret-key-123'),
    )
  }
  await assert.rejects(
    runOnJudge0({ filename: 'a.c', sourceCode: 'x', language: C }, { config: config(), fetchImpl: async () => { throw new Error('ECONNREFUSED secret-key-123') } }),
    (error) => error.code === 'EXECUTION_PROVIDER_UNAVAILABLE' && !error.message.includes('secret'),
  )
  await assert.rejects(
    runOnJudge0({ filename: 'a.c', sourceCode: 'x', language: C }, { config: parseJudge0Config({}) }),
    (error) => error.code === 'EXECUTION_PROVIDER_NOT_CONFIGURED' && error.status === 503,
  )
})

test('polling gives up after the configured wait', async () => {
  const fake = fakeJudge0([{ status: { id: 2, description: 'Processing' } }])
  await assert.rejects(
    runOnJudge0({ filename: 'a.c', sourceCode: 'x', language: C }, { config: config({ maxWaitMs: 20 }), fetchImpl: fake.fetchImpl }),
    (error) => error.code === 'EXECUTION_PROVIDER_TIMEOUT' && error.status === 504,
  )
})

test('the daily submission cap blocks further runs until the next UTC day', () => {
  const day = new Date('2030-01-01T10:00:00Z')
  reserveDailySubmission(2, day)
  reserveDailySubmission(2, day)
  assert.throws(() => reserveDailySubmission(2, day), (error) => error.status === 429 && error.code === 'DAILY_EXECUTION_LIMIT')
  assert.equal(reserveDailySubmission(2, new Date('2030-01-02T00:00:01Z')), 1)
})

test('language check reports configured IDs missing from the instance', async () => {
  const fetchImpl = async () => new Response(JSON.stringify([{ id: 50, name: 'C (GCC 9.2.0)' }, { id: 54, name: 'C++ (GCC 9.2.0)' }]), { status: 200 })
  const health = await checkJudge0Languages({ config: config(), fetchImpl, refresh: true })
  assert.equal(health.reachable, true)
  assert.equal(health.languages.c.name, 'C (GCC 9.2.0)')
  assert.match(health.error, /java \(62\)/)
})
