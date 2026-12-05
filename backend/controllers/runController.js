import { environment } from '../config/environment.js'
import { buildForBrowser } from '../services/browserBuildService.js'
import { compileSource } from '../services/compilerService.js'
import { compileAndRun } from '../services/executionService.js'
import { runOnJudge0 } from '../services/judge0Service.js'
import { createWorkspace, removeWorkspace } from '../services/workspaceService.js'

function runResponse(language, result) {
  return {
    success: result.compilationStatus === 'success',
    detectedLanguage: language.label,
    language: language.id,
    ...result,
    output: result.stdout,
    executionErrors: result.stderr,
    logs: result.compilationLogs,
  }
}

async function withWorkspace(filename, sourceCode, task) {
  let workspace
  try {
    workspace = await createWorkspace(filename, sourceCode)
    return await task(workspace)
  } finally {
    await removeWorkspace(workspace).catch((error) => {
      console.error('Unable to remove execution workspace:', error.message)
    })
  }
}

export async function runController(req, res, next) {
  const { filename, sourceCode, language, stdin } = req.validatedCode
  try {
    // Zero-cost hosting: compile here, run in the visitor's browser (never on this server).
    if (environment.executionProvider === 'browser') {
      const result = await buildForBrowser({ filename, sourceCode, language })
      res.json(runResponse(language, { executionProvider: 'browser', ...result }))
      return
    }

    // Judge0: programs run on the isolated Judge0 service, never in this process.
    // Compile here first so code that does not compile uses no Judge0 submission.
    if (environment.executionProvider === 'judge0') {
      const compilation = await withWorkspace(filename, sourceCode,
        (workspace) => compileSource({ workspace, filename, language }))
      if (!compilation.success) {
        res.json(runResponse(language, {
          executionProvider: 'judge0',
          compilationStatus: 'failed',
          compilationErrors: compilation.compilationErrors,
          compilationLogs: compilation.logs,
          executionStatus: 'not_run',
          stdout: '',
          stderr: '',
          exitCode: null,
          durationMs: 0,
        }))
        return
      }
      const result = await runOnJudge0({ filename, sourceCode, language, stdin })
      res.json(runResponse(language, result))
      return
    }

    // Local development: compile and run in containers of the local toolchain image.
    const result = await withWorkspace(filename, sourceCode,
      (workspace) => compileAndRun({ workspace, filename, language, stdin }))
    res.json(runResponse(language, { executionProvider: 'docker', ...result }))
  } catch (error) {
    next(error)
  }
}
