import { randomBytes } from 'node:crypto'
import path from 'node:path'
import { access } from 'node:fs/promises'
import { PROCESS_LIMITS } from '../config/compilerConfig.js'

const artifacts = new Map()

export async function registerArtifact(workspace, filePath, name) {
  const relativePath = path.relative(workspace.rootPath, filePath)
  if (!relativePath || relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
    throw new TypeError('Artifact path must be inside its temporary workspace.')
  }
  await access(filePath)
  const token = randomBytes(32).toString('hex')
  artifacts.set(token, {
    workspaceId: workspace.id,
    filePath,
    name,
    expiresAt: Date.now() + PROCESS_LIMITS.workspaceTtlMs,
  })
  return {
    name,
    downloadUrl: `/api/artifacts/${token}`,
    expiresInSeconds: Math.floor(PROCESS_LIMITS.workspaceTtlMs / 1000),
  }
}

export function resolveArtifact(token) {
  if (!/^[a-f0-9]{64}$/.test(token)) return null
  const artifact = artifacts.get(token)
  if (!artifact || artifact.expiresAt <= Date.now()) {
    artifacts.delete(token)
    return null
  }
  return artifact
}

export async function cleanupExpiredArtifacts() {
  const now = Date.now()
  for (const [token, artifact] of artifacts) {
    if (artifact.expiresAt <= now) artifacts.delete(token)
  }
}
