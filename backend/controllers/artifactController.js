import { resolveArtifact } from '../services/artifactService.js'
import { AppError } from '../utils/appError.js'

export function artifactController(req, res, next) {
  const artifact = resolveArtifact(req.params.token)
  if (!artifact) {
    return next(new AppError(404, 'ARTIFACT_NOT_FOUND', 'Artifact does not exist or has expired.'))
  }
  // The path comes from the server's own registry (registerArtifact), never from the
  // request. Local workspaces live under backend/.workspaces, a dot-folder that
  // send() would otherwise refuse with 404 ("dotfiles: ignore").
  res.download(artifact.filePath, artifact.name, { dotfiles: 'allow' }, (error) => {
    if (!error || res.headersSent) return
    next(error.status === 404 || error.code === 'ENOENT'
      ? new AppError(404, 'ARTIFACT_NOT_FOUND', 'Artifact does not exist or has expired.')
      : error)
  })
}
