// Web Worker that runs one Java program with CheerpJ, a Java virtual machine for
// the browser (https://cheerpj.com, free Community licence for educational and
// non-commercial use, loaded from the CheerpJ CDN). Built with CheerpJ.
//
// The page sends a JAR (the program's classes plus unicompiler.runtime.JavaLauncher,
// compiled by javac on the backend) and the standard input. The launcher calls the
// three native methods below. The page stops a program by terminating this worker:
// CheerpJ cannot interrupt a busy loop itself, but terminate() always works.
//
// This file is a classic worker served as-is from public/, because it loads the
// CheerpJ runtime with importScripts.
importScripts('https://cjrtnc.leaningtech.com/5.0/loader.js')

let job = null
let initialized = null

function post(message) {
  self.postMessage(message)
}

function bytesFromBase64(base64) {
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
}

function initialize(javaVersion) {
  if (!initialized) {
    initialized = cheerpjInit({
      version: javaVersion,
      status: 'none',
      natives: {
        async Java_unicompiler_runtime_JavaLauncher_stdin() { return job ? job.stdin || '' : '' },
        async Java_unicompiler_runtime_JavaLauncher_emit(lib, fd, text) { post({ type: 'output', fd, text }) },
        async Java_unicompiler_runtime_JavaLauncher_started() { post({ type: 'started' }) },
      },
    })
  }
  return initialized
}

self.onmessage = async ({ data }) => {
  // "prepare" starts downloading and initialising CheerpJ while the backend compiles.
  if (data?.type === 'prepare') {
    initialize(data.javaVersion || 17).then(() => post({ type: 'prepared' }), () => {})
    return
  }
  if (data?.type !== 'run' || job) return
  job = data
  try {
    await initialize(job.javaVersion || 17)
  } catch (error) {
    post({ type: 'error', message: `The Java runtime (CheerpJ) could not be loaded: ${error?.message || error}` })
    return
  }
  try {
    // CheerpJ's /str/ file system has no directories, so classes travel as one JAR.
    cheerpOSAddStringFile('/str/program.jar', bytesFromBase64(job.jarBase64))
    const exitCode = await cheerpjRunMain(job.launcherClass, '/str/program.jar', job.mainClass)
    post({ type: 'exit', exitCode })
  } catch (error) {
    post({ type: 'error', message: `The Java runtime failed: ${error?.message || error}` })
  }
}

post({ type: 'ready' })
