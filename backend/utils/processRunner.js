import { spawn as nodeSpawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { constants as fsConstants } from 'node:fs'
import { access } from 'node:fs/promises'
import path from 'node:path'
import { PROCESS_LIMITS, TOOL_ALLOWLIST, TOOLCHAIN_IMAGE } from '../config/compilerConfig.js'
import { environment } from '../config/environment.js'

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
  spawnOptions = {},
  killProcessGroup = false,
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
      if (child && !child.killed) {
        // gcc/javac start helper processes (cc1, as, the JVM); kill the whole group.
        if (killProcessGroup && child.pid) {
          try { process.kill(-child.pid, 'SIGKILL') } catch { child.kill('SIGKILL') }
        } else {
          child.kill()
        }
      }
    }

    try {
      child = spawn(executable, args, {
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        ...spawnOptions,
        ...(killProcessGroup ? { detached: true } : {}),
      })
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

const CONTAINER_ROOT = '/workspace'
const CONTAINER_PATH = /(^|=)\/workspace(?=\/|$)/g
const JVM_TOOLS = new Set(['javac', 'javap'])
const NATIVE_TOOLS = new Set(['gcc', 'g++', 'clang', 'clang++', 'wasi-clang', 'wasi-clang++'])
// Inside the local toolchain image wasi-sdk is always at /opt/wasi-sdk.
const DOCKER_WASI_SDK = '/opt/wasi-sdk'

/**
 * The command for an allowlisted tool. wasi-clang/wasi-clang++ are wasi-sdk's
 * Clang with its WASI sysroot; every other tool is the command of the same name.
 */
// javac and javap are short-lived JVMs: with one C1 compiler thread and the serial
// collector they start much faster on a small CPU share (javac 24 s -> 13 s at
// 0.1 CPU). Their output is unchanged. Not used for `java`, which runs programs.
export const JDK_TOOL_JVM_FLAGS = Object.freeze(['-J-XX:TieredStopAtLevel=1', '-J-XX:CICompilerCount=1', '-J-XX:+UseSerialGC'])

export function resolveTool(tool, sdkPath) {
  if (tool === 'wasi-clang' || tool === 'wasi-clang++') {
    const binary = tool === 'wasi-clang' ? 'clang' : 'clang++'
    // The image keeps only the wasm32-wasip1 sysroot, so the target is explicit.
    return {
      command: `${sdkPath}/bin/${binary}`,
      prefixArgs: ['--target=wasm32-wasip1', `--sysroot=${sdkPath}/share/wasi-sysroot`],
    }
  }
  if (tool === 'javac' || tool === 'javap') return { command: tool, prefixArgs: [...JDK_TOOL_JVM_FLAGS] }
  return { command: tool, prefixArgs: [] }
}
const MiB = 1024 * 1024
let prlimitPath

/** Map the analyzers' container paths (/workspace/...) onto a real workspace folder. */
export function mapWorkspaceArgs(args, rootPath) {
  return args.map((arg) => arg.replace(CONTAINER_PATH, (_, prefix) => `${prefix}${rootPath}`))
}

function hidePath(text, rootPath) {
  return rootPath && text ? text.split(rootPath).join(CONTAINER_ROOT) : text
}

async function findPrlimit() {
  if (prlimitPath !== undefined) return prlimitPath
  prlimitPath = null
  if (process.platform === 'linux') {
    for (const candidate of ['/usr/bin/prlimit', '/bin/prlimit']) {
      try { await access(candidate, fsConstants.X_OK); prlimitPath = candidate; break } catch { /* try next */ }
    }
  }
  return prlimitPath
}

function compilerUser() {
  const { compilerUid, compilerGid } = environment
  return compilerUid && compilerGid && process.getuid?.() === 0
    ? { uid: compilerUid, gid: compilerGid }
    : null
}

/**
 * Run an allowlisted compiler tool directly in this server's own image (TOOLCHAIN_MODE=native).
 * Used only for compilation and analysis: user programs are never executed natively.
 */
async function runNativeTool(tool, args, workspacePath, { timeoutMs, input, maxOutputBytes }) {
  if (tool === 'java' && !(args.length === 1 && args[0] === '--version')) {
    throw new ProcessExecutionError('NATIVE_EXECUTION_DISABLED',
      'Programs are never executed inside the backend; execution is delegated to the execution provider.')
  }
  const rootPath = workspacePath ? path.resolve(workspacePath) : null
  let toolArgs = rootPath ? mapWorkspaceArgs(args, rootPath) : [...args]
  if (JVM_TOOLS.has(tool)) toolArgs = ['-J-Xmx256m', '-J-Xss1m', '-J-XX:ActiveProcessorCount=1', ...toolArgs]

  const resolved = resolveTool(tool, environment.wasiSdkPath)
  toolArgs = [...resolved.prefixArgs, ...toolArgs]
  let executable = resolved.command
  let finalArgs = toolArgs
  const user = compilerUser()
  const prlimit = await findPrlimit()
  if (prlimit) {
    const limits = ['--core=0', `--fsize=${16 * MiB}`, '--nofile=256']
    if (NATIVE_TOOLS.has(tool)) limits.push(`--as=${2048 * MiB}`)
    if (user) limits.push('--nproc=256')
    executable = prlimit
    finalArgs = [...limits, '--', resolved.command, ...toolArgs]
  }

  const scratch = rootPath || environment.tmpDirectory
  try {
    const result = await runChild(executable, finalArgs, {
      timeoutMs,
      input,
      maxOutputBytes,
      killProcessGroup: process.platform !== 'win32',
      spawnOptions: {
        cwd: scratch,
        // Only what compilers need: never the server's secrets (JUDGE0_API_KEY etc.).
        env: { PATH: process.env.PATH || '/usr/local/bin:/usr/bin:/bin', LANG: 'C.UTF-8', HOME: scratch, TMPDIR: scratch },
        ...(user || {}),
      },
    })
    return { ...result, stdout: hidePath(result.stdout, rootPath), stderr: hidePath(result.stderr, rootPath) }
  } catch (error) {
    if (error instanceof ProcessExecutionError) {
      error.stdout = hidePath(error.stdout, rootPath)
      error.stderr = hidePath(error.stderr, rootPath)
      error.message = hidePath(error.message, rootPath)
    }
    throw error
  }
}

export function runTool(tool, args, workspacePath, {
  timeoutMs = PROCESS_LIMITS.compileTimeoutMs,
  input = '',
  maxOutputBytes = PROCESS_LIMITS.outputBytes,
} = {}) {
  if (!TOOL_ALLOWLIST.includes(tool)) {
    throw new TypeError('Requested tool is not in the compiler allowlist.')
  }
  if (environment.toolchainMode === 'native') {
    return runNativeTool(tool, args, workspacePath, { timeoutMs, input, maxOutputBytes })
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

  const resolved = resolveTool(tool, DOCKER_WASI_SDK)
  dockerArgs.push(
    '--env', 'LANG=C.UTF-8',
    '--env', 'HOME=/tmp',
    TOOLCHAIN_IMAGE,
    resolved.command,
    ...resolved.prefixArgs,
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
  if (environment.toolchainMode !== 'docker') {
    return Promise.reject(new ProcessExecutionError('NATIVE_EXECUTION_DISABLED',
      'Programs are never executed inside the backend; execution is delegated to the execution provider.'))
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