import path from 'node:path'
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { PROCESS_LIMITS } from '../config/compilerConfig.js'
import { ProcessExecutionError } from './processRunner.js'

const OUTPUT_NAME_PATTERN = /^[a-z0-9][a-z0-9_.-]{0,99}$/i

export async function writeOutputFile(workspace, name, content) {
  if (!OUTPUT_NAME_PATTERN.test(name) || name.includes('..')) {
    throw new TypeError('Invalid generated output filename.')
  }
  if (Buffer.byteLength(content, 'utf8') > PROCESS_LIMITS.outputBytes) {
    throw new ProcessExecutionError(
      'OUTPUT_LIMIT_EXCEEDED',
      `Generated analysis output exceeded the ${PROCESS_LIMITS.outputBytes} byte limit.`,
    )
  }
  await mkdir(workspace.outputsPath, { recursive: true })
  const filePath = path.join(workspace.outputsPath, name)
  await writeFile(filePath, content, { encoding: 'utf8', flag: 'wx' })
  return { filePath, name, content }
}

async function findFiles(directory, predicate) {
  let entries
  try {
    entries = await readdir(directory, { withFileTypes: true })
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }
  const files = []
  for (const entry of entries) {
    const filePath = path.join(directory, entry.name)
    if (entry.isDirectory()) files.push(...await findFiles(filePath, predicate))
    else if (entry.isFile() && predicate(filePath)) files.push(filePath)
  }
  return files
}

export function findGeneratedFiles(workspace, predicate) {
  return findFiles(workspace.rootPath, predicate)
}

export async function readTextFile(filePath) {
  const fileStats = await stat(filePath)
  if (fileStats.size > PROCESS_LIMITS.outputBytes) {
    throw new ProcessExecutionError(
      'OUTPUT_LIMIT_EXCEEDED',
      `Generated analysis output exceeded the ${PROCESS_LIMITS.outputBytes} byte limit.`,
    )
  }
  return readFile(filePath, 'utf8')
}
