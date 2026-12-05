// EXECUTION_PROVIDER=browser: compile a program so the visitor's browser can run it.
//
// The server only compiles. C and C++ are built by wasi-sdk's Clang into a
// WebAssembly (WASI preview 1) module; Java is compiled by javac and packed with
// a small launcher class into a JAR for CheerpJ, a JVM that runs in the browser.
// Nothing built here is ever executed on the server.
import path from 'node:path'
import { access, readFile, readdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import {
  PROCESS_LIMITS,
  WASI_C_FLAGS,
  WASI_CPP_EH_FLAGS,
  WASI_CPP_EH_LIBS,
  WASI_CPP_FLAGS,
  WASI_CPP_LIBS,
  WASI_LINK_FLAGS,
} from '../config/compilerConfig.js'
import { environment } from '../config/environment.js'
import { findJavaClass } from '../compiler-analysis/code-generation/javaArtifacts.js'
import { AppError } from '../utils/appError.js'
import { runTool } from '../utils/processRunner.js'
import { createStoredZip } from '../utils/zipArchive.js'
import { getToolchainAvailability, requireBrowserCompiler } from './toolchainService.js'
import { createWorkspace, removeWorkspace } from './workspaceService.js'

const LAUNCHER_SOURCE = fileURLToPath(new URL('../runtime/java/unicompiler/runtime/JavaLauncher.java', import.meta.url))
export const JAVA_LAUNCHER_CLASS = 'unicompiler.runtime.JavaLauncher'
// CheerpJ runtime version the launcher and the programs are compiled for.
export const JAVA_RELEASE = '17'
// Base64 adds a third; keep the JSON response reasonably small.
const MAX_BINARY_BYTES = 12 * 1024 * 1024

async function listFiles(root, relative = '') {
  const entries = await readdir(path.join(root, relative), { withFileTypes: true })
  const files = []
  for (const entry of entries) {
    const name = relative ? `${relative}/${entry.name}` : entry.name
    if (entry.isDirectory()) files.push(...await listFiles(root, name))
    else if (entry.isFile()) files.push(name)
  }
  return files
}

async function readClassFiles(classesRoot) {
  const names = (await listFiles(classesRoot)).filter((name) => name.endsWith('.class'))
  return Promise.all(names.map(async (name) => ({ name, content: await readFile(path.join(classesRoot, name)) })))
}

let launcherPromise = null

async function exists(file) {
  return access(file).then(() => true, () => false)
}

/** A file from docker/prebuild.mjs, or null when there is none. */
async function prebuilt(name) {
  if (!environment.prebuiltPath) return null
  const file = path.join(environment.prebuiltPath, name)
  return await exists(file) ? file : null
}

/** javac output for the launcher: prebuilt in the image, or compiled once per process. */
export function launcherClasses() {
  if (!launcherPromise) {
    launcherPromise = (async () => {
      const prebuiltClasses = await prebuilt('java-launcher/unicompiler/runtime/JavaLauncher.class')
      if (prebuiltClasses) return readClassFiles(path.join(environment.prebuiltPath, 'java-launcher'))
      const source = await readFile(LAUNCHER_SOURCE, 'utf8')
      const workspace = await createWorkspace('JavaLauncher.java', source)
      try {
        const result = await runTool('javac', [
          '--release', JAVA_RELEASE, '-proc:none', '-encoding', 'UTF-8',
          '-d', '/workspace/artifacts/classes', '/workspace/source/JavaLauncher.java',
        ], workspace.rootPath, { timeoutMs: PROCESS_LIMITS.compileTimeoutMs })
        if (result.exitCode !== 0) throw new Error(`The Java launcher did not compile: ${result.stderr}`)
        return await readClassFiles(workspace.classesPath)
      } finally {
        await removeWorkspace(workspace).catch(() => {})
      }
    })()
    launcherPromise.catch(() => { launcherPromise = null })
  }
  return launcherPromise
}

function limits() {
  return { ...environment.browserExecution }
}

function failedCompilation(result, toolchain) {
  return {
    compilationStatus: 'failed',
    compilationErrors: result.stderr || result.stdout || 'Compilation failed.',
    compilationLogs: `${result.stdout}${result.stderr}`,
    executionStatus: 'not_run',
    stdout: '',
    stderr: '',
    exitCode: null,
    durationMs: result.durationMs,
    browserToolchain: toolchain,
  }
}

function successfulBuild(result, toolchain, browserExecution) {
  return {
    compilationStatus: 'success',
    compilationErrors: '',
    compilationLogs: `${result.stdout}${result.stderr}`,
    // The program has not run yet: the browser runs it and reports the result.
    executionStatus: 'pending',
    stdout: '',
    stderr: '',
    exitCode: null,
    durationMs: result.durationMs,
    browserToolchain: toolchain,
    browserExecution,
  }
}

// The program includes <iostream> itself (at the start of a line).
const INCLUDES_IOSTREAM = /^[ \t]*#[ \t]*include[ \t]*<iostream>/m

/**
 * <iostream> precompiled with the same flags (docker/prebuild.mjs), for C++
 * programs that include it themselves: the header is most of the build time on
 * a small CPU. Only with native tools, which see this server's files.
 */
async function iostreamPch(language, sourceCode, exceptions) {
  if (language.id !== 'cpp' || environment.toolchainMode !== 'native' || !INCLUDES_IOSTREAM.test(sourceCode)) return null
  return prebuilt(exceptions ? 'wasi-iostream-eh.pch' : 'wasi-iostream.pch')
}

// The program writes try, throw or catch (comments and strings included, which only
// errs towards the exception-enabled build). See WASI_CPP_FLAGS in compilerConfig.js.
const USES_EXCEPTIONS = /\b(?:try|throw|catch)\b/

export function usesCppExceptions(sourceCode) {
  return USES_EXCEPTIONS.test(sourceCode)
}

async function buildNative(workspace, filename, language, sourceCode) {
  const tool = language.id === 'cpp' ? 'wasi-clang++' : 'wasi-clang'
  const exceptions = language.id === 'cpp' && usesCppExceptions(sourceCode)
  const flags = language.id !== 'cpp' ? WASI_C_FLAGS : exceptions ? WASI_CPP_EH_FLAGS : WASI_CPP_FLAGS
  const libs = language.id !== 'cpp' ? [] : exceptions ? WASI_CPP_EH_LIBS : WASI_CPP_LIBS
  const compile = (extra) => runTool(tool, [
    ...flags,
    ...extra,
    `/workspace/source/${filename}`,
    ...WASI_LINK_FLAGS,
    ...libs,
    '-o', '/workspace/artifacts/program.wasm',
  ], workspace.rootPath, { timeoutMs: PROCESS_LIMITS.compileTimeoutMs })
  const pch = await iostreamPch(language, sourceCode, exceptions)
  let result = await compile(pch ? ['-include-pch', pch] : [])
  // A precompiled header Clang refuses (for example built by another version):
  // compile again without it rather than report an error that is not the program's.
  if (pch && result.exitCode !== 0 && /precompiled|\.pch\b/i.test(result.stderr)) result = await compile([])
  const availability = await getToolchainAvailability()
  // "clang version 22.1.0-wasi-sdk (https://github.com/...)" -> "clang version 22.1.0-wasi-sdk"
  const clangVersion = (availability.wasiClang.version || 'wasi-sdk clang').split('\n')[0].replace(/ \(.*\)$/, '')
  const toolchain = `${clangVersion} → WebAssembly (wasm32-wasip1)`
  if (result.exitCode !== 0) return failedCompilation(result, toolchain)

  const binary = await readFile(path.join(workspace.artifactsPath, 'program.wasm'))
  if (binary.length > MAX_BINARY_BYTES) {
    throw new AppError(413, 'BINARY_TOO_LARGE', `The compiled program is larger than ${MAX_BINARY_BYTES} bytes.`)
  }
  return successfulBuild(result, toolchain, {
    kind: 'wasi',
    format: 'wasm32-wasip1',
    // Built with WebAssembly exception handling (exnref): not every browser supports it.
    exceptions,
    wasmBase64: binary.toString('base64'),
    limits: limits(),
  })
}

async function buildJava(workspace, filename) {
  const result = await runTool('javac', [
    '--release', JAVA_RELEASE, '-proc:none', '-Xlint:all', '-encoding', 'UTF-8',
    '-d', '/workspace/artifacts/classes', `/workspace/source/${filename}`,
  ], workspace.rootPath, { timeoutMs: PROCESS_LIMITS.compileTimeoutMs })
  const availability = await getToolchainAvailability()
  const toolchain = `${availability.javaCompiler.version || 'javac'} (--release ${JAVA_RELEASE}) → CheerpJ (Java ${JAVA_RELEASE} in the browser)`
  if (result.exitCode !== 0) return failedCompilation(result, toolchain)

  const main = await findJavaClass(workspace, filename)
  if (!main) {
    return failedCompilation({ ...result, stderr: 'Compilation succeeded but produced no top-level class.' }, toolchain)
  }
  const [program, launcher] = await Promise.all([readClassFiles(workspace.classesPath), launcherClasses()])
  const jar = createStoredZip([...launcher, ...program].map(({ name, content }) => ({ name, content })))
  if (jar.length > MAX_BINARY_BYTES) {
    throw new AppError(413, 'BINARY_TOO_LARGE', `The compiled program is larger than ${MAX_BINARY_BYTES} bytes.`)
  }
  return successfulBuild(result, toolchain, {
    kind: 'jvm',
    format: 'jar',
    javaVersion: Number(JAVA_RELEASE),
    jarBase64: jar.toString('base64'),
    launcherClass: JAVA_LAUNCHER_CLASS,
    mainClass: main.className,
    limits: limits(),
  })
}

export async function buildForBrowser({ filename, sourceCode, language }) {
  await requireBrowserCompiler(language)
  const workspace = await createWorkspace(filename, sourceCode)
  try {
    return language.id === 'java'
      ? await buildJava(workspace, filename)
      : await buildNative(workspace, filename, language, sourceCode)
  } catch (error) {
    if (error.code === 'PROCESS_TIMEOUT') {
      throw new AppError(504, 'COMPILATION_TIMEOUT', error.message)
    }
    throw error
  } finally {
    await removeWorkspace(workspace).catch((error) => {
      console.error('Unable to remove build workspace:', error.message)
    })
  }
}
