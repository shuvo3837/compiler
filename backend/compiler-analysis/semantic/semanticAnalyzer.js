import { phaseResult } from '../phaseResult.js'
import { isNativeSyntaxDiagnostic } from './diagnosticFormatter.js'

export function analyzeNativeSemantics({ language, compiler, syntax }) {
  const diagnostics = syntax.diagnostics
  const semanticErrors = diagnostics.errors.filter((item) => !isNativeSyntaxDiagnostic(item))
  const frontendFailure = syntax.result.data.compilerExitCode !== 0
    && semanticErrors.length === 0
  if (frontendFailure) {
    semanticErrors.push({ message: 'The compiler frontend rejected the program during semantic validation.' })
  }
  const status = semanticErrors.length ? 'failed' : 'completed'
  return phaseResult({
    phaseId: 'semantic_analysis',
    language,
    status,
    tool: `${compiler} semantic diagnostics via -fsyntax-only`,
    summary: semanticErrors.length
      ? 'Compiler semantic diagnostics indicate the program is not semantically valid.'
      : 'The compiler frontend accepted the program’s available semantic checks.',
    data: {
      compiler: compiler,
      diagnostics: diagnostics.diagnostics.filter((item) => !isNativeSyntaxDiagnostic(item)),
      coverage: 'Uses compiler diagnostics for name resolution, type compatibility, declarations, scopes, and function usage where reported; not a separate compiler pass.',
      diagnosticSource: 'GCC/G++ -fsyntax-only JSON diagnostics',
    },
    errors: semanticErrors,
    warnings: diagnostics.warnings,
    outputText: [
      `Semantic diagnostics from ${compiler}:`,
      diagnostics.raw.trim() || 'No compiler diagnostics.',
      '\nSemantic checks are integrated into the compiler frontend.',
    ].join('\n'),
  })
}

export function analyzeJavaSemantics({ syntax }) {
  const parseErrors = syntax.parserErrors
  const semanticErrors = syntax.diagnostics.errors.filter((item) => !parseErrors.includes(item))
  if (syntax.compilationResult.exitCode !== 0 && semanticErrors.length === 0 && !parseErrors.length) {
    semanticErrors.push({ message: 'javac rejected the source; no semantic diagnostic could be extracted.' })
  }
  const status = semanticErrors.length ? 'failed' : 'completed'
  return phaseResult({
    phaseId: 'semantic_analysis',
    language: 'java',
    status,
    tool: 'javac -proc:none -Xlint:all -XDrawDiagnostics',
    summary: semanticErrors.length
      ? 'javac reported semantic/type-checking errors.'
      : 'javac completed its integrated attribution and type checks.',
    data: {
      diagnostics: syntax.diagnostics.diagnostics.filter((item) => !parseErrors.includes(item)),
      coverage: 'javac diagnostics include symbol resolution, types, assignments, methods, and scopes as reported by the compiler.',
      compilerExitCode: syntax.compilationResult.exitCode,
      integratedFrontend: true,
    },
    errors: semanticErrors,
    warnings: syntax.diagnostics.warnings,
    outputText: [
      'Semantic diagnostics from javac:',
      syntax.diagnostics.raw.trim() || 'No compiler diagnostics.',
      '\njavac combines parsing, attribution, and type checking; these diagnostics are not an independent semantic pass.',
    ].join('\n'),
  })
}
