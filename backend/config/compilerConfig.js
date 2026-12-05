import path from 'node:path'
import { BACKEND_ROOT } from './environment.js'

export const TOOLCHAIN_IMAGE = 'unicompiler-toolchain:local'
export const WORKSPACE_ROOT = path.join(BACKEND_ROOT, '.workspaces')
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
  compileTimeoutMs: 15_000,
  executionTimeoutMs: 5_000,
  analysisTimeoutMs: 20_000,
  workspaceTtlMs: 10 * 60 * 1000,
  maxConcurrentRequests: 8,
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
})

export const TOOL_ALLOWLIST = Object.freeze([
  'gcc',
  'g++',
  'clang',
  'clang++',
  'javac',
  'java',
  'javap',
])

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