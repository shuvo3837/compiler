import { DEFAULT_ANALYSIS_OPTIMIZATION } from '../../config/compilerConfig.js'
import { unavailablePhase } from '../phaseResult.js'
import { analyzeNativeLexically } from '../lexical/lexicalAnalyzer.js'
import { analyzeNativeSyntax } from '../syntax/syntaxAnalyzer.js'
import { analyzeNativeSemantics } from '../semantic/semanticAnalyzer.js'
import { generateNativeIntermediate } from '../intermediate/intermediateGenerator.js'
import { analyzeNativeOptimization } from '../optimization/optimizationAnalyzer.js'
import { generateNativeCode } from '../code-generation/codeGenerator.js'

export async function analyzeNativePipeline({
  language,
  compiler,
  frontend,
  workspace,
  filename,
  toolchain,
  optimizationLevel = DEFAULT_ANALYSIS_OPTIMIZATION,
}) {
  const phases = []
  const lexical = await analyzeNativeLexically({
    language,
    compiler,
    frontend,
    frontendAvailable: toolchain[frontend === 'clang' ? 'clang' : 'clangpp']?.supported === true,
    workspace,
    filename,
  })
  phases.push(lexical)
  if (lexical.status === 'failed') {
    phases.push(...skippedAfterLexical(language, 'Lexical analysis reported errors.'))
    return phases
  }

  const syntax = await analyzeNativeSyntax({
    language,
    compiler,
    frontend,
    frontendAvailable: toolchain[frontend === 'clang' ? 'clang' : 'clangpp']?.supported === true,
    workspace,
    filename,
  })
  phases.push(syntax.result)
  if (syntax.failed) {
    phases.push(
      skipped(language, 'semantic_analysis', 'Syntax analysis failed.'),
      skipped(language, 'intermediate_code', 'Syntax analysis failed.'),
      skipped(language, 'code_optimization', 'Syntax analysis failed.'),
      skipped(language, 'code_generation', 'Syntax analysis failed.'),
    )
    return phases
  }

  const semantics = analyzeNativeSemantics({ language, compiler, syntax })
  phases.push(semantics)
  if (semantics.status === 'failed') {
    phases.push(
      skipped(language, 'intermediate_code', 'Semantic analysis failed.'),
      skipped(language, 'code_optimization', 'Semantic analysis failed.'),
      skipped(language, 'code_generation', 'Semantic analysis failed.'),
    )
    return phases
  }

  const intermediate = await generateNativeIntermediate({ language, compiler, workspace, filename })
  phases.push(intermediate)
  phases.push(await analyzeNativeOptimization({
    language,
    compiler,
    workspace,
    filename,
    optimizationLevel,
    originalFile: intermediate.status === 'completed'
      ? intermediate.outputFile?.filename : null,
  }))
  phases.push(await generateNativeCode({
    language,
    compiler,
    workspace,
    filename,
    optimizationLevel,
  }))
  return phases
}

function skipped(language, phaseId, reason) {
  return unavailablePhase({
    phaseId,
    language,
    tool: 'analysis pipeline',
    summary: 'This dependent phase was not run.',
    reason,
  })
}

function skippedAfterLexical(language, reason) {
  return [
    'syntax_analysis',
    'semantic_analysis',
    'intermediate_code',
    'code_optimization',
    'code_generation',
  ].map((phaseId) => skipped(language, phaseId, reason))
}

