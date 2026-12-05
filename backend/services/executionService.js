import { compileSource, getEngine } from './compilerService.js'
import { PROCESS_LIMITS } from '../config/compilerConfig.js'
import { AppError } from '../utils/appError.js'

export async function compileAndRun(
  { workspace, filename, language, stdin = '' },
  { compile = compileSource, engineFor = getEngine } = {},
) {
  const compilation = await compile({ workspace, filename, language })
  if (!compilation.success) {
    return {
      compilationStatus: 'failed',
      compilationErrors: compilation.compilationErrors,
      compilationLogs: compilation.logs,
      executionStatus: 'not_run',
      stdout: '',
      stderr: '',
      exitCode: null,
      durationMs: 0,
    }
  }

  const engine = engineFor(language)
  let execution
  try {
    execution = await engine.run(workspace, stdin, filename, {
      timeoutMs: PROCESS_LIMITS.executionTimeoutMs,
    })
  } catch (error) {
    if (error.code === 'PROCESS_TIMEOUT') {
      throw new AppError(504, 'EXECUTION_TIMEOUT', error.message, {
        stdout: error.stdout,
        stderr: error.stderr,
        durationMs: error.durationMs,
      })
    }
    if (error.code === 'OUTPUT_LIMIT_EXCEEDED') {
      throw new AppError(413, error.code, error.message, {
        stdout: error.stdout,
        stderr: error.stderr,
        durationMs: error.durationMs,
      })
    }
    throw error
  }

  return {
    compilationStatus: 'success',
    compilationErrors: '',
    compilationLogs: compilation.logs,
    executionStatus: execution.exitCode === 0 ? 'success' : 'failed',
    stdout: execution.stdout,
    stderr: execution.stderr,
    exitCode: execution.exitCode,
    durationMs: execution.durationMs,
  }
}