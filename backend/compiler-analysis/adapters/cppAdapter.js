import { analyzeNativePipeline } from './nativePipeline.js'

export function analyzeCpp({ workspace, filename, toolchain, optimizationLevel }) {
  return analyzeNativePipeline({
    language: 'cpp',
    compiler: 'g++',
    frontend: 'clang++',
    workspace,
    filename,
    toolchain,
    optimizationLevel,
  })
}
