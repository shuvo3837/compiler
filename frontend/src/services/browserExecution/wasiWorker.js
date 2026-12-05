// Web Worker that runs one C/C++ program compiled to WebAssembly (WASI).
// The page stops the program by terminating this worker, which is immediate
// even inside an infinite loop.
import { createWasiHost, describeTrap, OutputLimitExceeded } from './wasiRuntime.js'

self.onmessage = async ({ data }) => {
  if (data?.type !== 'run') return
  const post = (message) => self.postMessage(message)
  const startedAt = performance.now()
  try {
    const binary = Uint8Array.from(atob(data.wasmBase64), (c) => c.charCodeAt(0))
    const module = await WebAssembly.compile(binary)
    const host = createWasiHost({
      stdin: new TextEncoder().encode(data.stdin || ''),
      maxOutputBytes: data.maxOutputBytes,
      onOutput: (fd, text) => post({ type: 'output', fd, text }),
    })
    const instance = await WebAssembly.instantiate(module, host.imports(module))
    post({ type: 'started' })
    const runStartedAt = performance.now()
    try {
      const exitCode = host.start(instance)
      post({ type: 'exit', exitCode, durationMs: Math.round(performance.now() - runStartedAt) })
    } catch (error) {
      const durationMs = Math.round(performance.now() - runStartedAt)
      if (error instanceof OutputLimitExceeded) post({ type: 'output_limit', durationMs })
      else post({ type: 'runtime_error', message: describeTrap(error), detail: String(error?.message || error), durationMs })
    }
  } catch (error) {
    // Could not load the program at all (invalid module, unsupported import, ...).
    post({ type: 'error', message: String(error?.message || error), durationMs: Math.round(performance.now() - startedAt) })
  }
}
