import path from 'node:path'
import { compileSource } from '../services/compilerService.js'
import { readGeneratedClass } from '../engines/javaEngine.js'
import { createWorkspace, removeWorkspace, retainWorkspace } from '../services/workspaceService.js'
import { registerArtifact } from '../services/artifactService.js'
import { compilerResponse } from '../utils/responseFormatter.js'

export async function compileController(req, res, next) {
  let workspace
  let retain = false
  try {
    const { filename, sourceCode, language } = req.validatedCode
    workspace = await createWorkspace(filename, sourceCode)
    const compilation = await compileSource({ workspace, filename, language })
    let artifact = null
    if (compilation.success) {
      if (language.id === 'java') {
        const generatedClass = await readGeneratedClass(workspace, filename)
        if (generatedClass) {
          artifact = await registerArtifact(workspace, generatedClass.path, generatedClass.name)
        }
      } else {
        artifact = await registerArtifact(
          workspace,
          path.join(workspace.artifactsPath, 'program'),
          'program',
        )
      }
    }
    if (artifact) {
      retainWorkspace(workspace)
      retain = true
    }
    res.json(compilerResponse({
      success: compilation.success,
      language,
      compilationStatus: compilation.compilationStatus,
      compilationErrors: compilation.compilationErrors,
      logs: compilation.logs,
      artifact,
    }))
  } catch (error) {
    next(error)
  } finally {
    if (!retain) {
      await removeWorkspace(workspace).catch((error) => {
        console.error('Unable to remove compilation workspace:', error.message)
      })
    }
  }
}