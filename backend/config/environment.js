import 'dotenv/config'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const configDirectory = path.dirname(fileURLToPath(import.meta.url))
export const BACKEND_ROOT = path.resolve(configDirectory, '..')

function positiveInteger(value, fallback) {
  const parsed = Number.parseInt(value, 10)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback
}

function positiveNumber(value, fallback) {
  const parsed = Number.parseFloat(value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

function oneOf(name, value, allowed, fallback) {
  const normalized = (value || '').trim().toLowerCase()
  if (!normalized) return fallback
  if (!allowed.includes(normalized)) {
    throw new Error(`${name} must be one of: ${allowed.join(', ')} (got "${value}").`)
  }
  return normalized
}

// Local development only: the Vite dev server (5173) and `vite preview` (4173),
// through either loopback name (browsers treat them as different origins).
export const DEFAULT_CORS_ORIGINS = Object.freeze([
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
])

function splitOrigins(value) {
  return (value || '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean)
}

/**
 * Browser origins allowed to call the API: CORS_ORIGINS plus FRONTEND_URL.
 * Outside production an empty configuration falls back to the local Vite
 * origins; in production it falls back to nothing (no browser origin allowed),
 * so a forgotten variable never opens the API to localhost pages.
 */
export function parseCorsOrigins(value, { frontendUrl = '', production = false } = {}) {
  const origins = [...new Set([...splitOrigins(value), ...splitOrigins(frontendUrl)])]
  for (const origin of origins) {
    let url
    try { url = new URL(origin) } catch { throw new Error(`Invalid CORS origin "${origin}".`) }
    if (url.origin !== origin) {
      throw new Error(`CORS origin "${origin}" must be a bare origin such as https://example.vercel.app (no path).`)
    }
  }
  if (origins.length) return origins
  return production ? [] : [...DEFAULT_CORS_ORIGINS]
}

// Express "trust proxy" setting. Leave unset for direct local use. Behind one
// reverse proxy hop (Railway's edge, Caddy, nginx) use 1 or "loopback" so rate
// limiting sees each visitor's address instead of the proxy's.
export function parseTrustProxy(value) {
  const normalized = (value || '').trim()
  if (!normalized || normalized.toLowerCase() === 'false') return false
  if (normalized.toLowerCase() === 'true') {
    throw new Error('TRUST_PROXY=true trusts any client-supplied X-Forwarded-For; use 1, "loopback" or explicit proxy addresses.')
  }
  if (/^\d+$/.test(normalized)) return Number(normalized)
  return normalized
}

export function parseJudge0Config(env) {
  const apiUrl = (env.JUDGE0_API_URL || '').trim().replace(/\/+$/, '')
  if (apiUrl) {
    let url
    try { url = new URL(apiUrl) } catch { throw new Error('JUDGE0_API_URL must be an absolute http(s) URL.') }
    if (!['https:', 'http:'].includes(url.protocol)) throw new Error('JUDGE0_API_URL must use https.')
  }
  const host = apiUrl ? new URL(apiUrl).host : ''
  const rapidApi = host.endsWith('.rapidapi.com')
  return Object.freeze({
    apiUrl,
    apiKey: (env.JUDGE0_API_KEY || '').trim(),
    // RapidAPI listings authenticate with X-RapidAPI-Key/X-RapidAPI-Host;
    // self-hosted Judge0 uses X-Auth-Token (its documented default).
    authHeader: (env.JUDGE0_AUTH_HEADER || '').trim() || (rapidApi ? 'X-RapidAPI-Key' : 'X-Auth-Token'),
    rapidApiHost: rapidApi ? host : '',
    languageIds: Object.freeze({
      c: positiveInteger(env.JUDGE0_LANGUAGE_ID_C, 50),
      cpp: positiveInteger(env.JUDGE0_LANGUAGE_ID_CPP, 54),
      java: positiveInteger(env.JUDGE0_LANGUAGE_ID_JAVA, 62),
      multiFile: positiveInteger(env.JUDGE0_LANGUAGE_ID_MULTI_FILE, 89),
    }),
    cpuTimeLimitSeconds: positiveNumber(env.JUDGE0_CPU_TIME_LIMIT, 5),
    wallTimeLimitSeconds: positiveNumber(env.JUDGE0_WALL_TIME_LIMIT, 10),
    memoryLimitKb: positiveInteger(env.JUDGE0_MEMORY_LIMIT_KB, 128000),
    requestTimeoutMs: positiveInteger(env.JUDGE0_REQUEST_TIMEOUT_MS, 10_000),
    pollIntervalMs: positiveInteger(env.JUDGE0_POLL_INTERVAL_MS, 750),
    maxWaitMs: positiveInteger(env.JUDGE0_MAX_WAIT_MS, 30_000),
    // 0 disables the cap.
    dailySubmissionLimit: env.JUDGE0_DAILY_SUBMISSION_LIMIT === '0'
      ? 0
      : positiveInteger(env.JUDGE0_DAILY_SUBMISSION_LIMIT, 500),
  })
}

function buildEnvironment(env) {
  const nodeEnvironment = env.NODE_ENV || 'development'
  const production = nodeEnvironment === 'production'
  return Object.freeze({
    port: positiveInteger(env.PORT, 3001),
    // Loopback locally; cloud containers must listen on all interfaces (HOST=0.0.0.0).
    host: (env.HOST || '').trim() || '127.0.0.1',
    nodeEnvironment,
    production,
    corsOrigins: parseCorsOrigins(env.CORS_ORIGINS, { frontendUrl: env.FRONTEND_URL, production }),
    trustProxy: parseTrustProxy(env.TRUST_PROXY),
    // docker: every compiler runs in a container of the local toolchain image (local development).
    // native: compilers are installed in this server's own image (Railway); user programs are never run natively.
    toolchainMode: oneOf('TOOLCHAIN_MODE', env.TOOLCHAIN_MODE, ['docker', 'native'], 'docker'),
    // docker: run programs in local Docker containers. judge0: run them on a Judge0 service.
    // browser: the backend only compiles (C/C++ to WebAssembly, Java to a JAR); the
    // visitor's browser runs the program, so the server never executes user code.
    executionProvider: oneOf('EXECUTION_PROVIDER', env.EXECUTION_PROVIDER, ['docker', 'judge0', 'browser'], 'docker'),
    // wasi-sdk (Clang + WASI sysroot) used for browser builds of C and C++.
    wasiSdkPath: (env.WASI_SDK_PATH || '').trim() || '/opt/wasi-sdk',
    // Optional files from docker/prebuild.mjs that speed up browser builds on a
    // small CPU; unset or missing means the same builds, only slower.
    prebuiltPath: (env.PREBUILT_PATH || '').trim() || null,
    // Limits the browser enforces on every run (sent with the build).
    browserExecution: Object.freeze({
      timeLimitMs: positiveInteger(env.BROWSER_TIME_LIMIT_MS, 10_000),
      maxOutputBytes: positiveInteger(env.BROWSER_MAX_OUTPUT_BYTES, 1024 * 1024),
      memoryLimitMb: positiveInteger(env.BROWSER_MEMORY_LIMIT_MB, 256),
    }),
    // Compiler time limits. Raise them on small shared CPUs (free hosting tiers):
    // there javac alone can take several seconds.
    compileTimeoutMs: positiveInteger(env.COMPILE_TIMEOUT_MS, 15_000),
    analysisTimeoutMs: positiveInteger(env.ANALYSIS_TIMEOUT_MS, 20_000),
    toolProbeTimeoutMs: positiveInteger(env.TOOL_PROBE_TIMEOUT_MS, 4_000),
    workspaceRoot: path.resolve((env.WORKSPACE_ROOT || '').trim() || path.join(BACKEND_ROOT, '.workspaces')),
    // Compiler/execution jobs handled at once by this process (others get 429).
    maxConcurrentJobs: positiveInteger(env.MAX_CONCURRENT_JOBS, 8),
    // Compile/run/compiler-step requests accepted per client IP per minute.
    rateLimitPerMinute: positiveInteger(env.RATE_LIMIT_PER_MINUTE, 20),
    compilerUid: env.COMPILER_UID ? positiveInteger(env.COMPILER_UID, null) : null,
    compilerGid: env.COMPILER_GID ? positiveInteger(env.COMPILER_GID, null) : null,
    judge0: parseJudge0Config(env),
    tmpDirectory: os.tmpdir(),
  })
}

export { buildEnvironment }
export const environment = buildEnvironment(process.env)
