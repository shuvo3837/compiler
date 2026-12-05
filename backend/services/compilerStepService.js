import { COMPILER_PHASES } from '../compiler-analysis/index.js'
import { DEFAULT_ANALYSIS_OPTIMIZATION } from '../config/compilerConfig.js'
import { getEngine } from './compilerService.js'
import { requireCompiler } from './toolchainService.js'

export async function analyzeSource({
  workspace,
  filename,
  sourceCode,
  language,
  optimizationLevel = DEFAULT_ANALYSIS_OPTIMIZATION,
}) {
  const toolchain = await requireCompiler(language)
  const phases = await getEngine(language).analyze(
    workspace,
    filename,
    sourceCode,
    { toolchain, optimizationLevel },
  )
  if (phases.length !== COMPILER_PHASES.length
    || phases.some((phase, index) => phase.phase !== COMPILER_PHASES[index].id)) {
    throw new Error('Compiler engine returned an invalid phase sequence.')
  }
  return phases
}
