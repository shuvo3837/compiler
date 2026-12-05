// Runs a program that the backend compiled for the browser (EXECUTION_PROVIDER=browser).
//
// C/C++ arrive as WebAssembly (WASI) and run in wasiWorker.js. Java arrives as a
// JAR and runs in public/java-worker.js on CheerpJ. Each run gets a fresh Web
// Worker; the time limit, the output limit and the Stop button terminate it.

const JAVA_INIT_LIMIT_MS = 120_000 // first use downloads the CheerpJ runtime
const DEFAULT_LIMITS = { timeLimitMs: 10_000, maxOutputBytes: 1024 * 1024 }

function createJavaWorker() {
  return new Worker(`${import.meta.env.BASE_URL}java-worker.js`)
}

function createWasiWorker() {
  return new Worker(new URL('./wasiWorker.js', import.meta.url), { type: 'module' })
}

/**
 * Start loading CheerpJ before the build arrives, so its start-up overlaps
 * compilation. Returns a worker for runInBrowser({ preparedWorker }).
 */
export function prepareJavaWorker(javaVersion = 17) {
  const worker = createJavaWorker()
  worker.postMessage({ type: 'prepare', javaVersion })
  return worker
}

/**
 * @param {object} build response.browserExecution from POST /api/run
 * @param {string} stdin
 * @param {{ signal?: AbortSignal, preparedWorker?: Worker, onOutput?: (fd: number, text: string) => void }} options
 * @returns {Promise<{ status: 'exited'|'runtime_error'|'timeout'|'output_limit'|'stopped'|'error',
 *   exitCode: number|null, stdout: string, stderr: string, runtimeError: string|null,
 *   durationMs: number|null, outputTruncated: boolean, limits: object }>}
 */
export function runInBrowser(build, stdin = '', { signal, preparedWorker, onOutput } = {}) {
  const limits = { ...DEFAULT_LIMITS, ...(build.limits || {}) }
  const java = build.kind === 'jvm'
  if (!java && preparedWorker) preparedWorker.terminate()
  const worker = java ? (preparedWorker || createJavaWorker()) : createWasiWorker()

  return new Promise((resolve) => {
    let stdout = ''
    let stderr = ''
    let outputBytes = 0
    let truncated = false
    let startedAt = null
    let finished = false
    let timer = null
    const encoder = new TextEncoder()

    const finish = (result) => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      worker.terminate()
      const durationMs = result.durationMs ?? (startedAt === null ? null : Math.round(performance.now() - startedAt))
      resolve({
        exitCode: null,
        runtimeError: null,
        ...result,
        durationMs,
        stdout,
        stderr,
        outputTruncated: truncated || result.status === 'output_limit',
        limits,
      })
    }

    const append = (fd, text) => {
      // Java output is limited here; WebAssembly output is also limited inside the worker.
      const size = encoder.encode(text).length
      if (outputBytes + size > limits.maxOutputBytes) {
        truncated = true
        finish({ status: 'output_limit' })
        return
      }
      outputBytes += size
      if (fd === 2) stderr += text
      else stdout += text
      onOutput?.(fd, text)
    }

    const onAbort = () => finish({ status: 'stopped' })
    if (signal?.aborted) { onAbort(); return }
    signal?.addEventListener('abort', onAbort)

    worker.onmessage = ({ data }) => {
      if (finished) return
      switch (data.type) {
        case 'ready':
          if (java) {
            worker.postMessage({
              type: 'run', jarBase64: build.jarBase64, launcherClass: build.launcherClass,
              mainClass: build.mainClass, javaVersion: build.javaVersion, stdin,
            })
          }
          break
        case 'started':
          // The time limit counts the program only, not loading the runtime.
          startedAt = performance.now()
          clearTimeout(timer)
          timer = setTimeout(() => finish({ status: 'timeout' }), limits.timeLimitMs)
          break
        case 'output': append(data.fd, data.text); break
        case 'exit': finish({ status: 'exited', exitCode: data.exitCode, durationMs: data.durationMs }); break
        case 'output_limit': finish({ status: 'output_limit', durationMs: data.durationMs }); break
        case 'runtime_error': finish({ status: 'runtime_error', runtimeError: data.message, durationMs: data.durationMs }); break
        case 'error':
          finish({ status: 'error', runtimeError: build.exceptions
            ? `${data.message} This program uses C++ exceptions, which need WebAssembly exception handling (exnref): a recent Chrome, Edge or Firefox supports it; Safari does not yet.`
            : data.message })
          break
        default: break
      }
    }
    worker.onerror = (event) => {
      event.preventDefault?.()
      finish({ status: 'error', runtimeError: java
        ? `The Java runtime could not start in this browser: ${event.message || 'unknown error'}`
        : `The WebAssembly runner could not start: ${event.message || 'unknown error'}` })
    }

    // Until the program starts, allow time to load the runtime (CheerpJ downloads on first use).
    timer = setTimeout(() => finish({
      status: 'error',
      runtimeError: java
        ? 'The Java runtime (CheerpJ) did not load in time. Check the network connection and try again.'
        : 'The WebAssembly program did not start in time.',
    }), java ? JAVA_INIT_LIMIT_MS : 30_000)

    if (!java) {
      worker.postMessage({ type: 'run', wasmBase64: build.wasmBase64, stdin, maxOutputBytes: limits.maxOutputBytes })
    } else if (preparedWorker) {
      // A prepared worker already sent "ready" before this listener existed.
      worker.postMessage({
        type: 'run', jarBase64: build.jarBase64, launcherClass: build.launcherClass,
        mainClass: build.mainClass, javaVersion: build.javaVersion, stdin,
      })
    }
  })
}
