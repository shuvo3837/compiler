import path from 'node:path'
import { access } from 'node:fs/promises'
import { findGeneratedFiles } from '../../utils/fileManager.js'

export async function findJavaClass(workspace, filename) {
  const classesRoot = path.join(workspace.rootPath, 'artifacts', 'classes')
  const expectedName = path.basename(filename, path.extname(filename))
  const classFiles = await findGeneratedFiles(workspace, (file) => file.endsWith('.class'))
  const topLevel = classFiles.filter((file) => !path.basename(file).includes('$'))
  const classPath = topLevel.find((file) => path.basename(file, '.class') === expectedName) || topLevel[0]
  if (!classPath) return null
  const relative = path.relative(classesRoot, classPath)
  const className = relative.slice(0, -'.class'.length).split(path.sep).join('.')
  return {
    className,
    classPath,
    name: path.basename(classPath),
  }
}

export async function javaClassArtifact(workspace, filename) {
  const result = await findJavaClass(workspace, filename)
  if (!result) return null
  await access(result.classPath)
  return {
    path: result.classPath,
    name: result.name,
    type: 'java-bytecode',
    className: result.className,
  }
}
