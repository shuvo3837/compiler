import { analyzeJavaLexically } from '../lexical/lexicalAnalyzer.js'
import { unavailablePhase } from '../phaseResult.js'
import { analyzeJavaSyntax } from '../syntax/syntaxAnalyzer.js'
import { analyzeJavaSemantics } from '../semantic/semanticAnalyzer.js'
import { generateJavaIntermediate } from '../intermediate/intermediateGenerator.js'
import { unavailableJavaOptimization } from '../optimization/optimizationAnalyzer.js'
import { generateJavaCode } from '../code-generation/codeGenerator.js'

export async function analyzeJava({ workspace, filename, sourceCode }) {
  const phases = []
  const lexical = analyzeJavaLexically(sourceCode)
  phases.push(lexical)
  if (lexical.status === 'failed') {
    phases.push(...SKIPPED_PHASES.map((phaseId) => skipped(phaseId, 'Approximate lexical analysis found errors.')))
    return phases
  }

  const syntax = await analyzeJavaSyntax({ workspace, filename })
  phases.push(syntax.result)
  if (syntax.failed) {
    phases.push(
      skipped('semantic_analysis', 'Syntax analysis failed.'),
      skipped('intermediate_code', 'Syntax analysis failed.'),
      skipped('code_optimization', 'Syntax analysis failed.'),
      skipped('code_generation', 'Syntax analysis failed.'),
    )
    return phases
  }

  const semantic = analyzeJavaSemantics({ syntax })
  phases.push(semantic)
  if (semantic.status === 'failed') {
    phases.push(
      skipped('intermediate_code', 'Semantic analysis failed.'),
      skipped('code_optimization', 'Semantic analysis failed.'),
      skipped('code_generation', 'Semantic analysis failed.'),
    )
    return phases
  }

  phases.push(await generateJavaIntermediate({ workspace, filename }))
  phases.push(unavailableJavaOptimization())
  phases.push(await generateJavaCode({ workspace, filename }))
  return phases
}

const SKIPPED_PHASES = [
  'syntax_analysis',
  'semantic_analysis',
  'intermediate_code',
  'code_optimization',
  'code_generation',
]

function skipped(phaseId, reason) {
  return unavailablePhase({
    phaseId,
    language: 'java',
    tool: 'analysis pipeline',
    summary: 'This dependent phase was not run.',
    reason,
  })
}
