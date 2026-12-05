import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { PROCESS_LIMITS, WORKSPACE_ROOT } from '../config/compilerConfig.js'

const workspaces = new Map()

export async function initializeWorkspaceRoot() {
  await mkdir(WORKSPACE_ROOT, { recursive: true })
  const entries = await readdir(WORKSPACE_ROOT, { withFileTypes: true })
  await Promise.all(entries.map((entry) => rm(path.join(WORKSPACE_ROOT, entry.name), {
    recursive: true,
    force: true,
  })))
}

export async function createWorkspace(filename, sourceCode) {
  await mkdir(WORKSPACE_ROOT, { recursive: true })
  const rootPath = await mkdtemp(path.join(WORKSPACE_ROOT, 'session-'))
  const id = path.basename(rootPath).slice('session-'.length) || randomUUID()
  const workspace = {
    id,
    rootPath,
    sourcePath: path.join(rootPath, 'source', filename),
    sourceDirectory: path.join(rootPath, 'source'),
    outputsPath: path.join(rootPath, 'outputs'),
    artifactsPath: path.join(rootPath, 'artifacts'),
    classesPath: path.join(rootPath, 'artifacts', 'classes'),
    expiresAt: null,
  }
  try {
    await Promise.all([
      mkdir(workspace.sourceDirectory, { recursive: true }),
      mkdir(workspace.outputsPath, { recursive: true }),
      mkdir(workspace.artifactsPath, { recursive: true }),
      mkdir(workspace.classesPath, { recursive: true }),
    ])
    await writeFile(workspace.sourcePath, sourceCode, { encoding: 'utf8', flag: 'wx' })
    workspaces.set(id, workspace)
    return workspace
  } catch (error) {
    await rm(rootPath, { recursive: true, force: true })
    throw error
  }
}

export function getWorkspace(id) {
  return workspaces.get(id) || null
}

export function retainWorkspace(workspace) {
  workspace.expiresAt = Date.now() + PROCESS_LIMITS.workspaceTtlMs
}

export async function removeWorkspace(workspace) {
  if (!workspace || !workspaces.has(workspace.id)) return
  workspaces.delete(workspace.id)
  await rm(workspace.rootPath, { recursive: true, force: true })
}

export async function cleanupExpiredWorkspaces() {
  const now = Date.now()
  const expired = [...workspaces.values()]
    .filter((workspace) => workspace.expiresAt !== null && workspace.expiresAt <= now)
  await Promise.all(expired.map(removeWorkspace))
}