import { analyzeNativePipeline } from './nativePipeline.js'

export function analyzeC({ workspace, filename, toolchain, optimizationLevel }) {
  return analyzeNativePipeline({
    language: 'c',
    compiler: 'gcc',
    frontend: 'clang',
    workspace,
    filename,
    toolchain,
    optimizationLevel,
  })
}
