import { resolveArtifact } from '../services/artifactService.js'
import { AppError } from '../utils/appError.js'

export function artifactController(req, res, next) {
  const artifact = resolveArtifact(req.params.token)
  if (!artifact) {
    return next(new AppError(404, 'ARTIFACT_NOT_FOUND', 'Artifact does not exist or has expired.'))
  }
  res.download(artifact.filePath, artifact.name, (error) => {
    if (error && !res.headersSent) next(error)
  })
}
