import { PROCESS_LIMITS } from '../config/compilerConfig.js'
import { analyzeJava } from '../compiler-analysis/adapters/javaAdapter.js'
import { findJavaClass, javaClassArtifact } from '../compiler-analysis/code-generation/javaArtifacts.js'
import { runTool } from '../utils/processRunner.js'

const CLASS_OUTPUT_PATH = '/workspace/artifacts/classes'

export const javaEngine = {
  compiler: 'javac',
  async compile(workspace, filename) {
    return runTool('javac', [
      '-proc:none',
      '-Xlint:all',
      '-d', CLASS_OUTPUT_PATH,
      `/workspace/source/${filename}`,
    ], workspace.rootPath, { timeoutMs: PROCESS_LIMITS.compileTimeoutMs })
  },
  async run(workspace, stdin, filename) {
    const mainClass = await findJavaClass(workspace, filename)
    if (!mainClass) {
      return {
        exitCode: 1,
        stdout: '',
        stderr: 'Compilation succeeded but no top-level class matching the source filename was generated.',
        durationMs: 0,
      }
    }
    return runTool('java', [
      '-Xmx128m',
      '-Xss512k',
      '-XX:ActiveProcessorCount=1',
      '-cp', CLASS_OUTPUT_PATH,
      mainClass.className,
    ], workspace.rootPath, {
      timeoutMs: PROCESS_LIMITS.executionTimeoutMs,
      input: stdin,
    })
  },
  async analyze(workspace, filename, sourceCode) {
    return analyzeJava({ workspace, filename, sourceCode })
  },
}

export async function readGeneratedClass(workspace, filename) {
  return javaClassArtifact(workspace, filename)
}
