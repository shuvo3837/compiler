import { analyzeSource } from '../services/compilerStepService.js'
import { createWorkspace, removeWorkspace, retainWorkspace } from '../services/workspaceService.js'
import { registerArtifact } from '../services/artifactService.js'
import { writeOutputFile } from '../utils/fileManager.js'

export async function compilerStepController(req, res, next) {
  let workspace
  let retain = false
  let hasOutputs = false
  try {
    const { filename, sourceCode, language, optimizationLevel } = req.validatedCode
    const effectiveOptimizationLevel = language.id === 'java' ? null : optimizationLevel
    workspace = await createWorkspace(filename, sourceCode)
    const phases = await analyzeSource({
      workspace,
      filename,
      sourceCode,
      language,
      optimizationLevel: effectiveOptimizationLevel,
    })
    for (const phase of phases) {
      if (phase.outputFile?.content) {
        const output = await writeOutputFile(workspace, phase.outputFile.filename, phase.outputFile.content)
        const download = await registerArtifact(workspace, output.filePath, output.name)
        phase.outputFile = {
          filename: output.name,
          name: output.name,
          content: output.content,
          downloadUrl: download.downloadUrl,
        }
        hasOutputs = true
      }
      const downloads = []
      for (const artifact of phase.artifacts || []) {
        const registered = await registerArtifact(workspace, artifact.path, artifact.name)
        downloads.push({
          name: artifact.name,
          type: artifact.type,
          downloadUrl: registered.downloadUrl,
        })
        hasOutputs = true
      }
      phase.artifacts = downloads
    }
    if (hasOutputs) {
      retainWorkspace(workspace)
      retain = true
    }
    res.json({
      success: true,
      detectedLanguage: language.label,
      language: language.id,
      optimizationLevel: effectiveOptimizationLevel,
      phases: phases.map((phase) => ({
        ...phase,
        analysisResults: phase.content,
      })),
    })
  } catch (error) {
    next(error)
  } finally {
    if (!retain) {
      await removeWorkspace(workspace).catch((error) => {
        console.error('Unable to remove analysis workspace:', error.message)
      })
    }
  }
}
