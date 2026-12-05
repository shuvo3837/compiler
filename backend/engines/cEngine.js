import { C_FLAGS, PROCESS_LIMITS } from '../config/compilerConfig.js'
import { runCompiledProgram, runTool } from '../utils/processRunner.js'
import { analyzeC } from '../compiler-analysis/adapters/cAdapter.js'

const sourceInContainer = (filename) => `/workspace/source/${filename}`
const artifactInContainer = (name) => `/workspace/artifacts/${name}`

export function createCEngine({
  compiler = 'gcc',
  flags = C_FLAGS,
  analyzer = analyzeC,
} = {}) {
  return {
    compiler,
    async compile(workspace, filename) {
      return runTool(compiler, [
        ...flags,
        sourceInContainer(filename),
        '-o', artifactInContainer('program'),
      ], workspace.rootPath, { timeoutMs: PROCESS_LIMITS.compileTimeoutMs })
    },
    async run(workspace, stdin) {
      return runCompiledProgram(workspace.rootPath, stdin)
    },
    async analyze(workspace, filename, sourceCode, options) {
      return analyzer({
        workspace,
        filename,
        sourceCode,
        toolchain: options.toolchain,
        optimizationLevel: options.optimizationLevel,
      })
    },
  }
}

export const cEngine = createCEngine()