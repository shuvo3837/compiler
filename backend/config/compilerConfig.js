import { environment } from './environment.js'

export const TOOLCHAIN_IMAGE = 'unicompiler-toolchain:local'
export const WORKSPACE_ROOT = environment.workspaceRoot
export const SUPPORTED_LANGUAGES = Object.freeze({
  '.c': { id: 'c', label: 'C', compiler: 'gcc', engine: 'c' },
  '.cpp': { id: 'cpp', label: 'C++', compiler: 'g++', engine: 'cpp' },
  '.cc': { id: 'cpp', label: 'C++', compiler: 'g++', engine: 'cpp' },
  '.java': { id: 'java', label: 'Java', compiler: 'javac', engine: 'java' },
})

export const PROCESS_LIMITS = Object.freeze({
  sourceBytes: 64 * 1024,
  stdinBytes: 64 * 1024,
  outputBytes: 1024 * 1024,
  compileTimeoutMs: environment.compileTimeoutMs,
  executionTimeoutMs: 5_000,
  analysisTimeoutMs: environment.analysisTimeoutMs,
  workspaceTtlMs: 10 * 60 * 1000,
  maxConcurrentRequests: environment.maxConcurrentJobs,
})

export const OPTIMIZATION_LEVELS = Object.freeze(['O0', 'O1', 'O2', 'O3'])
export const DEFAULT_ANALYSIS_OPTIMIZATION = 'O2'
export const MINIMUM_TOOL_VERSIONS = Object.freeze({
  gcc: 9,
  gpp: 10,
  clang: 10,
  clangpp: 10,
  javaCompiler: 11,
  java: 11,
  // wasi-sdk 33 (LLVM 22) is the first release whose libc++ supports C++ exceptions.
  wasiClang: 22,
})

export const TOOL_ALLOWLIST = Object.freeze([
  'gcc',
  'g++',
  'clang',
  'clang++',
  'javac',
  'java',
  'javap',
  // wasi-sdk's Clang, used only to build C/C++ for execution in the browser.
  'wasi-clang',
  'wasi-clang++',
])

/** Flags for browser builds (wasm32-wasip1). The resulting program runs in the visitor's browser. */
export const WASI_LINK_FLAGS = Object.freeze([
  // 8 MiB stack like a typical Linux main thread; at most 256 MiB of memory.
  '-Wl,-z,stack-size=8388608',
  `-Wl,--max-memory=${environment.browserExecution.memoryLimitMb * 1024 * 1024}`,
  '-Wl,--strip-all',
  // clock() and signal() are emulated by wasi-libc only on request.
  '-D_WASI_EMULATED_PROCESS_CLOCKS', '-lwasi-emulated-process-clocks',
  '-D_WASI_EMULATED_SIGNAL', '-lwasi-emulated-signal',
])
export const WASI_C_FLAGS = Object.freeze(['-std=c17', '-O2', '-Wall', '-Wextra', '-fdiagnostics-color=never'])
// C++ is built in one of two ways, chosen per program (browserBuildService.js):
//  - without exceptions, for programs that never write try, throw or catch. These
//    run in every browser with WebAssembly. A library exception nobody could catch
//    (such as vector::at out of range) aborts, which is what an uncaught exception
//    does anyway.
//  - with WebAssembly exception handling, for programs that do. wasi-sdk 33's
//    exception-enabled libc++/libunwind use the standard (exnref) instructions;
//    Clang still emits the legacy ones by default, and browsers refuse a module
//    that mixes the two. exnref needs a recent Chrome/Edge or Firefox; Safari does
//    not support it yet.
const WASI_CPP_BASE_FLAGS = ['-std=c++20', '-O2', '-Wall', '-Wextra', '-fdiagnostics-color=never']
export const WASI_CPP_FLAGS = Object.freeze([...WASI_CPP_BASE_FLAGS, '-fno-exceptions'])
export const WASI_CPP_LIBS = Object.freeze([])
export const WASI_CPP_EH_FLAGS = Object.freeze([...WASI_CPP_BASE_FLAGS, '-fwasm-exceptions', '-mllvm', '-wasm-use-legacy-eh=false'])
export const WASI_CPP_EH_LIBS = Object.freeze(['-lunwind'])

export const C_FLAGS = Object.freeze([
  '-std=c17',
  '-Wall',
  '-Wextra',
  '-pedantic',
  '-O0',
  '-fdiagnostics-color=never',
])

export const CPP_FLAGS = Object.freeze([
  '-std=c++20',
  '-Wall',
  '-Wextra',
  '-pedantic',
  '-O0',
  '-fdiagnostics-color=never',
])