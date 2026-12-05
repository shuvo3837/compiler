import { cEngine } from '../engines/cEngine.js'
import { cppEngine } from '../engines/cppEngine.js'
import { javaEngine } from '../engines/javaEngine.js'
import { requireCompiler } from './toolchainService.js'

const engines = { c: cEngine, cpp: cppEngine, java: javaEngine }

export function getEngine(language) {
  const engine = engines[language.engine]
  if (!engine) throw new TypeError('No compiler engine is configured for the detected language.')
  return engine
}

export async function compileSource({ workspace, filename, language }) {
  await requireCompiler(language)
  const result = await getEngine(language).compile(workspace, filename)
  return {
    success: result.exitCode === 0,
    compilationStatus: result.exitCode === 0 ? 'success' : 'failed',
    compilationErrors: result.exitCode === 0 ? '' : result.stderr,
    logs: `${result.stdout}${result.stderr}`,
    exitCode: result.exitCode,
    durationMs: result.durationMs,
    processResult: result,
  }
}
