import { compileAndRun } from '../services/executionService.js'
import { createWorkspace, removeWorkspace } from '../services/workspaceService.js'

export async function runController(req, res, next) {
  let workspace
  try {
    const { filename, sourceCode, language, stdin } = req.validatedCode
    workspace = await createWorkspace(filename, sourceCode)
    const result = await compileAndRun({ workspace, filename, language, stdin })
    res.json({
      success: result.compilationStatus === 'success',
      detectedLanguage: language.label,
      language: language.id,
      ...result,
      output: result.stdout,
      executionErrors: result.stderr,
      logs: result.compilationLogs,
    })
  } catch (error) {
    next(error)
  } finally {
    await removeWorkspace(workspace).catch((error) => {
      console.error('Unable to remove execution workspace:', error.message)
    })
  }
}
