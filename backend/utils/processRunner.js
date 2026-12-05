import { spawn as nodeSpawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { PROCESS_LIMITS, TOOL_ALLOWLIST, TOOLCHAIN_IMAGE } from '../config/compilerConfig.js'

const DOCKER = 'docker'

function containerUserArgs() {
  if (typeof process.getuid === 'function' && typeof process.getgid === 'function') {
    return ['--user', `${process.getuid()}:${process.getgid()}`]
  }
  return []
}

export class ProcessExecutionError extends Error {
  constructor(code, message, result = {}) {
    super(message)
    this.name = 'ProcessExecutionError'
    this.code = code
    this.stdout = result.stdout || ''
    this.stderr = result.stderr || ''
    this.exitCode = result.exitCode ?? null
    this.durationMs = result.durationMs ?? 0
  }
}

function runChild(executable, args, {
  timeoutMs = PROCESS_LIMITS.compileTimeoutMs,
  maxOutputBytes = PROCESS_LIMITS.outputBytes,
  input = '',
  containerName,
} = {}, spawn = nodeSpawn) {
  return new Promise((resolve, reject) => {
    const startedAt = Date.now()
    let child
    let stdout = ''
    let stderr = ''
    let outputBytes = 0
    let failure = null
    let settled = false
    let stopping = false
    let cleanupPromise = null

    const durationMs = () => Date.now() - startedAt
    const result = (exitCode) => ({ stdout, stderr, exitCode, durationMs: durationMs() })

    const cleanupContainer = () => {
      if (!containerName || stopping) return cleanupPromise
      stopping = true
      cleanupPromise = (async () => {
        await spawnCleanup(['stop', '--time', '1', containerName], spawn)
        await spawnCleanup(['rm', '--force', containerName], spawn)
      })()
      return cleanupPromise
    }

    const failAndStop = (error) => {
      if (failure) return
      failure = error
      cleanupContainer()
      if (child && !child.killed) child.kill()
    }

    try {
      child = spawn(executable, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    } catch (error) {
      reject(new ProcessExecutionError('PROCESS_START_FAILED', error.message))
      return
    }

    const timer = setTimeout(() => {
      failAndStop(new ProcessExecutionError(
        'PROCESS_TIMEOUT',
        `Process exceeded the ${timeoutMs} ms time limit.`,
        result(null),
      ))
    }, timeoutMs)

    const capture = (stream, chunk) => {
      outputBytes += chunk.length
      if (outputBytes > maxOutputBytes) {
        failAndStop(new ProcessExecutionError(
          'OUTPUT_LIMIT_EXCEEDED',
          `Process output exceeded the ${maxOutputBytes} byte limit.`,
          result(null),
        ))
        return
      }
      if (stream === 'stdout') stdout += chunk.toString('utf8')
      else stderr += chunk.toString('utf8')
    }

    child.stdout.on('data', (chunk) => capture('stdout', chunk))
    child.stderr.on('data', (chunk) => capture('stderr', chunk))
    child.stdin.on('error', () => {})
    child.on('error', (error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(new ProcessExecutionError('PROCESS_START_FAILED', error.message, result(null)))
    })
    child.on('close', async (exitCode) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (failure) {
        await cleanupPromise
        failure.stdout = stdout
        failure.stderr = stderr
        failure.durationMs = durationMs()
        reject(failure)
      } else {
        resolve(result(exitCode))
      }
    })
    child.stdin.end(input)
  })
}

function spawnCleanup(args, spawn) {
  return new Promise((resolve) => {
    let cleanup
    try {
      cleanup = spawn(DOCKER, args, { stdio: 'ignore', windowsHide: true })
    } catch {
      resolve()
      return
    }
    const timer = setTimeout(() => {
      if (!cleanup.killed) cleanup.kill()
      resolve()
    }, 2_000)
    cleanup.on('error', () => {
      clearTimeout(timer)
      resolve()
    })
    cleanup.on('close', () => {
      clearTimeout(timer)
      resolve()
    })
  })
}

export function runHostProcess(args, options = {}) {
  return runChild(DOCKER, args, options)
}

export function runTool(tool, args, workspacePath, {
  timeoutMs = PROCESS_LIMITS.compileTimeoutMs,
  input = '',
  maxOutputBytes = PROCESS_LIMITS.outputBytes,
} = {}) {
  if (!TOOL_ALLOWLIST.includes(tool)) {
    throw new TypeError('Requested tool is not in the compiler allowlist.')
  }

  const containerName = `uni-${randomUUID().replaceAll('-', '')}`
  const dockerArgs = [
    'run',
    '--rm',
    '--name', containerName,
    '--network', 'none',
    '--read-only',
    '--cap-drop=ALL',
    '--security-opt=no-new-privileges',
    '--pids-limit=64',
    '--memory=256m',
    '--memory-swap=256m',
    '--cpus=1',
    '--ulimit=core=0',
    '--ulimit=fsize=16777216',
    '--tmpfs=/tmp:rw,noexec,nosuid,size=67108864',
    ...containerUserArgs(),
  ]

  if (workspacePath) {
    dockerArgs.push('--mount', `type=bind,source=${workspacePath},target=/workspace`)
    dockerArgs.push('--workdir', '/workspace')
  }

  dockerArgs.push(
    '--env', 'LANG=C.UTF-8',
    '--env', 'HOME=/tmp',
    TOOLCHAIN_IMAGE,
    tool,
    ...args,
  )

  return runChild(DOCKER, dockerArgs, {
    timeoutMs,
    input,
    maxOutputBytes,
    containerName,
  })
}

export function runCompiledProgram(workspacePath, input = '', options = {}) {
  const containerName = `uni-${randomUUID().replaceAll('-', '')}`
  const dockerArgs = [
    'run',
    '--rm',
    '--name', containerName,
    '--network', 'none',
    '--read-only',
    '--cap-drop=ALL',
    '--security-opt=no-new-privileges',
    '--pids-limit=64',
    '--memory=256m',
    '--memory-swap=256m',
    '--cpus=1',
    '--ulimit=core=0',
    '--ulimit=fsize=16777216',
    '--tmpfs=/tmp:rw,noexec,nosuid,size=67108864',
    ...containerUserArgs(),
    '--mount', `type=bind,source=${workspacePath},target=/workspace,readonly`,
    '--workdir', '/workspace',
    '--env', 'LANG=C.UTF-8',
    '--env', 'HOME=/tmp',
    TOOLCHAIN_IMAGE,
    './artifacts/program',
  ]
  return runChild('docker', dockerArgs, {
    timeoutMs: options.timeoutMs || PROCESS_LIMITS.executionTimeoutMs,
    input,
    maxOutputBytes: options.maxOutputBytes || PROCESS_LIMITS.outputBytes,
    containerName,
  })
}