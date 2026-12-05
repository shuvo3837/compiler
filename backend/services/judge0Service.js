// Judge0 execution provider (https://ce.judge0.com/ documents the API).
// The backend submits code and polls for the result; the API key never leaves
// the server and is never included in responses or error messages.
import { environment } from '../config/environment.js'
import { PROCESS_LIMITS } from '../config/compilerConfig.js'
import { AppError } from '../utils/appError.js'
import { createStoredZip } from '../utils/zipArchive.js'

export const JUDGE0_STATUS = Object.freeze({
  IN_QUEUE: 1,
  PROCESSING: 2,
  ACCEPTED: 3,
  WRONG_ANSWER: 4,
  TIME_LIMIT_EXCEEDED: 5,
  COMPILATION_ERROR: 6,
  // 7-12: Runtime Error (SIGSEGV, SIGXFSZ, SIGFPE, SIGABRT, NZEC, Other)
  INTERNAL_ERROR: 13,
  EXEC_FORMAT_ERROR: 14,
})

const RESULT_FIELDS = 'token,status,status_id,stdout,stderr,compile_output,message,exit_code,exit_signal,time,wall_time,memory'

export function judge0Configured(config = environment.judge0) {
  return Boolean(config.apiUrl)
}

const encode = (text) => Buffer.from(text ?? '', 'utf8').toString('base64')
const decode = (text) => (text ? Buffer.from(text, 'base64').toString('utf8') : '')

function truncate(text) {
  const limit = PROCESS_LIMITS.outputBytes
  if (Buffer.byteLength(text, 'utf8') <= limit) return { text, truncated: false }
  return { text: Buffer.from(text, 'utf8').subarray(0, limit).toString('utf8'), truncated: true }
}

export function judge0Headers(config) {
  const headers = { 'content-type': 'application/json', accept: 'application/json' }
  if (config.apiKey) {
    if (config.authHeader.toLowerCase() === 'authorization') {
      headers.authorization = /\s/.test(config.apiKey) ? config.apiKey : `Bearer ${config.apiKey}`
    } else {
      headers[config.authHeader] = config.apiKey
    }
  }
  if (config.rapidApiHost) headers['X-RapidAPI-Host'] = config.rapidApiHost
  return headers
}

async function judge0Request(config, method, pathAndQuery, body, fetchImpl) {
  let response
  try {
    response = await fetchImpl(`${config.apiUrl}${pathAndQuery}`, {
      method,
      headers: judge0Headers(config),
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(config.requestTimeoutMs),
    })
  } catch {
    throw new AppError(503, 'EXECUTION_PROVIDER_UNAVAILABLE', 'The code execution service could not be reached. Try again shortly.')
  }
  const text = await response.text()
  let data = null
  try { data = text ? JSON.parse(text) : null } catch { data = null }
  if (response.ok) return data

  const detail = data && typeof data === 'object'
    ? Object.entries(data).map(([key, value]) => `${key}: ${[].concat(value).join(', ')}`).join('; ').slice(0, 300)
    : ''
  if (response.status === 401 || response.status === 403) {
    throw new AppError(502, 'EXECUTION_PROVIDER_AUTH',
      'The code execution service rejected the backend credentials. The server administrator must check JUDGE0_API_KEY.')
  }
  if (response.status === 429) {
    throw new AppError(429, 'EXECUTION_PROVIDER_RATE_LIMITED',
      'The code execution service quota or rate limit was reached. Try again later.')
  }
  if (response.status === 503) {
    throw new AppError(503, 'EXECUTION_PROVIDER_BUSY', 'The code execution service is busy (queue full). Try again shortly.')
  }
  if (response.status === 422 || response.status === 400) {
    throw new AppError(502, 'EXECUTION_PROVIDER_REJECTED', `The code execution service rejected the submission${detail ? ` (${detail})` : ''}.`)
  }
  throw new AppError(502, 'EXECUTION_PROVIDER_ERROR', `The code execution service returned HTTP ${response.status}.`)
}

/** Top-level class Judge0 must run, and its package, from the Java source. */
export function javaEntryPoint(sourceCode, filename) {
  const withoutComments = sourceCode.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ')
  const packageName = withoutComments.match(/^\s*package\s+([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*;/m)?.[1] || null
  const publicClass = withoutComments.match(/\bpublic\s+(?:(?:final|abstract|strictfp)\s+)*(?:class|record|enum|interface)\s+([A-Za-z_$][\w$]*)/)?.[1]
  const className = publicClass || filename.replace(/\.java$/i, '')
  return { className, packageName, qualifiedName: packageName ? `${packageName}.${className}` : className }
}

// Judge0 multi-file programs run these Bash scripts in the sandbox. The JDK
// location differs between Judge0 images, so the scripts look for it.
function javaScripts(className, qualifiedName) {
  const find = (tool) => `TOOL="$(command -v ${tool} || ls -1 /usr/local/openjdk*/bin/${tool} /usr/lib/jvm/*/bin/${tool} 2>/dev/null | head -n 1)"`
  return {
    compile: `#!/bin/bash\n${find('javac')}\nexec "$TOOL" -encoding UTF-8 -d . ${className}.java\n`,
    run: `#!/bin/bash\n${find('java')}\nexec "$TOOL" -cp . ${qualifiedName}\n`,
  }
}

export function buildJudge0Submission({ filename, sourceCode, language, stdin = '' }, config = environment.judge0) {
  const submission = {
    stdin: encode(stdin),
    cpu_time_limit: config.cpuTimeLimitSeconds,
    wall_time_limit: config.wallTimeLimitSeconds,
    memory_limit: config.memoryLimitKb,
  }
  if (language.id === 'c' || language.id === 'cpp') {
    return { ...submission, language_id: config.languageIds[language.id], source_code: encode(sourceCode), mode: 'single-file' }
  }
  if (language.id !== 'java') throw new TypeError(`Unsupported language for Judge0: ${language.id}`)

  const entry = javaEntryPoint(sourceCode, filename)
  // Judge0's standard Java language compiles the source as Main; other class
  // names are submitted as a documented "Multi-file program" with explicit scripts.
  if (entry.qualifiedName === 'Main') {
    return { ...submission, language_id: config.languageIds.java, source_code: encode(sourceCode), mode: 'single-file' }
  }
  const scripts = javaScripts(entry.className, entry.qualifiedName)
  const archive = createStoredZip([
    { name: `${entry.className}.java`, content: sourceCode },
    { name: 'compile', content: scripts.compile, mode: 0o755 },
    { name: 'run', content: scripts.run, mode: 0o755 },
  ])
  return {
    ...submission,
    language_id: config.languageIds.multiFile,
    additional_files: archive.toString('base64'),
    mode: 'multi-file',
  }
}

export function mapJudge0Result(result, config = environment.judge0) {
  const statusId = Number(result.status?.id ?? result.status_id)
  const statusDescription = result.status?.description || `Status ${statusId}`
  const compileOutput = decode(result.compile_output)
  const stdout = truncate(decode(result.stdout))
  const stderr = truncate(decode(result.stderr))
  const message = decode(result.message)
  const timeSeconds = result.time == null ? null : Number(result.time)
  const common = {
    executionProvider: 'judge0',
    providerStatus: { id: statusId, description: statusDescription },
    timeSeconds,
    wallTimeSeconds: result.wall_time == null ? null : Number(result.wall_time),
    memoryKb: result.memory == null ? null : Number(result.memory),
    limits: {
      cpuTimeSeconds: config.cpuTimeLimitSeconds,
      wallTimeSeconds: config.wallTimeLimitSeconds,
      memoryKb: config.memoryLimitKb,
    },
    outputTruncated: stdout.truncated || stderr.truncated,
    durationMs: timeSeconds == null ? 0 : Math.round(timeSeconds * 1000),
  }

  if (statusId === JUDGE0_STATUS.COMPILATION_ERROR) {
    return {
      ...common,
      compilationStatus: 'failed',
      compilationErrors: compileOutput || message || 'Compilation failed.',
      compilationLogs: compileOutput,
      executionStatus: 'not_run',
      stdout: '',
      stderr: '',
      exitCode: null,
    }
  }
  if (statusId === JUDGE0_STATUS.INTERNAL_ERROR || statusId === JUDGE0_STATUS.EXEC_FORMAT_ERROR) {
    throw new AppError(502, 'EXECUTION_PROVIDER_ERROR', `The code execution service failed: ${statusDescription}${message ? ` (${message.trim()})` : ''}.`)
  }
  if (statusId === JUDGE0_STATUS.TIME_LIMIT_EXCEEDED) {
    throw new AppError(504, 'EXECUTION_TIMEOUT',
      `Time limit exceeded (limits: ${config.cpuTimeLimitSeconds}s CPU, ${config.wallTimeLimitSeconds}s wall clock).`,
      { stdout: stdout.text, stderr: stderr.text, ...common })
  }
  const exitCode = result.exit_code == null ? null : Number(result.exit_code)
  const runtimeError = statusId >= 7 && statusId <= 12
  return {
    ...common,
    compilationStatus: 'success',
    compilationErrors: '',
    compilationLogs: compileOutput,
    executionStatus: !runtimeError && (exitCode === 0 || exitCode === null) ? 'success' : 'failed',
    stdout: stdout.text,
    stderr: runtimeError && !stderr.text && message ? `${statusDescription}: ${message.trim()}` : stderr.text,
    exitCode,
    exitSignal: result.exit_signal == null ? null : Number(result.exit_signal),
    runtimeError: runtimeError ? statusDescription : null,
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// Server-wide daily ceiling on Judge0 submissions (cost control). Per-visitor
// rate limits alone do not bound spend when many visitors arrive at once.
const dailyUsage = { day: '', count: 0 }
export function reserveDailySubmission(limit, now = new Date()) {
  const day = now.toISOString().slice(0, 10)
  if (dailyUsage.day !== day) { dailyUsage.day = day; dailyUsage.count = 0 }
  if (limit > 0 && dailyUsage.count >= limit) {
    throw new AppError(429, 'DAILY_EXECUTION_LIMIT',
      'This site has reached its daily code-execution limit. Please try again tomorrow (UTC).')
  }
  dailyUsage.count += 1
  return dailyUsage.count
}

/** Compile and run on Judge0; resolves with the same shape as the local Docker provider. */
export async function runOnJudge0(request, { config = environment.judge0, fetchImpl = fetch } = {}) {
  if (!judge0Configured(config)) {
    throw new AppError(503, 'EXECUTION_PROVIDER_NOT_CONFIGURED',
      'Code execution is not configured on this server (JUDGE0_API_URL is missing).')
  }
  const { mode, ...submission } = buildJudge0Submission(request, config)
  reserveDailySubmission(config.dailySubmissionLimit)
  const created = await judge0Request(config, 'POST', '/submissions?base64_encoded=true&wait=false', submission, fetchImpl)
  const token = created?.token
  if (!token || !/^[A-Za-z0-9-]+$/.test(token)) {
    throw new AppError(502, 'EXECUTION_PROVIDER_ERROR', 'The code execution service did not return a submission token.')
  }
  const deadline = Date.now() + config.maxWaitMs
  for (;;) {
    const result = await judge0Request(config, 'GET',
      `/submissions/${token}?base64_encoded=true&fields=${RESULT_FIELDS}`, undefined, fetchImpl)
    const statusId = Number(result?.status?.id ?? result?.status_id)
    if (statusId !== JUDGE0_STATUS.IN_QUEUE && statusId !== JUDGE0_STATUS.PROCESSING) {
      return { ...mapJudge0Result(result, config), submissionMode: mode }
    }
    if (Date.now() >= deadline) {
      throw new AppError(504, 'EXECUTION_PROVIDER_TIMEOUT',
        'The code execution service did not finish in time. It may be overloaded; try again shortly.')
    }
    await sleep(config.pollIntervalMs)
  }
}

let languageCache = null
/** Live check used by /api/health/execution: is the service reachable and are the configured languages present? */
export async function checkJudge0Languages({ config = environment.judge0, fetchImpl = fetch, refresh = false } = {}) {
  if (!judge0Configured(config)) return { configured: false, reachable: false, languages: null, error: 'JUDGE0_API_URL is not set.' }
  if (!refresh && languageCache && languageCache.expiresAt > Date.now()) return languageCache.value
  let value
  try {
    const list = await judge0Request(config, 'GET', '/languages', undefined, fetchImpl)
    const byId = new Map((Array.isArray(list) ? list : []).map((item) => [Number(item.id), item.name]))
    const languages = Object.fromEntries(Object.entries(config.languageIds)
      .map(([key, id]) => [key, { id, name: byId.get(id) || null, available: byId.has(id) }]))
    const missing = Object.entries(languages).filter(([, item]) => !item.available).map(([key, item]) => `${key} (${item.id})`)
    value = {
      configured: true,
      reachable: true,
      languages,
      error: missing.length ? `Language IDs not offered by this Judge0 instance: ${missing.join(', ')}.` : null,
    }
  } catch (error) {
    value = { configured: true, reachable: false, languages: null, error: error.message }
  }
  languageCache = { value, expiresAt: Date.now() + 10 * 60_000 }
  return value
}
