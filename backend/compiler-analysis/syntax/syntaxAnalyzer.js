import { C_FLAGS, CPP_FLAGS, PROCESS_LIMITS } from '../../config/compilerConfig.js'
import { runTool } from '../../utils/processRunner.js'
import { phaseResult } from '../phaseResult.js'
import {
  formatGccDiagnostics,
  formatJavacDiagnostics,
  isJavaSyntaxDiagnostic,
  isNativeSyntaxDiagnostic,
} from '../semantic/diagnosticFormatter.js'
import { extractClangAst, syntaxSummary } from './astExtractor.js'

export async function analyzeNativeSyntax({
  language,
  compiler,
  frontend,
  frontendAvailable,
  workspace,
  filename,
}) {
  const containerSource = `/workspace/source/${filename}`
  const standardFlag = language === 'cpp' ? '-std=c++20' : '-std=c17'
  const compilerFlags = language === 'cpp' ? CPP_FLAGS : C_FLAGS
  let validation
  try {
    validation = await runTool(compiler, [
      ...compilerFlags.filter((flag) => !flag.startsWith('-O') && !flag.startsWith('-std=')),
      standardFlag,
      '-fsyntax-only',
      '-fdiagnostics-format=json',
      containerSource,
    ], workspace.rootPath, { timeoutMs: PROCESS_LIMITS.analysisTimeoutMs })
  } catch (error) {
    return {
      result: phaseResult({
        phaseId: 'syntax_analysis',
        language,
        status: 'failed',
        tool: `${compiler} -fsyntax-only`,
        summary: 'The compiler syntax check could not complete.',
        data: { errorCode: error.code || 'SYNTAX_CHECK_FAILED' },
        errors: [error.message],
      }),
      diagnostics: { diagnostics: [], errors: [], warnings: [], raw: '' },
      parserErrors: [error.message],
      failed: true,
    }
  }
  const diagnostics = formatGccDiagnostics(validation.stderr)
  let ast = { available: false, kind: null, nodeCount: 0, text: '' }
  let astTool = frontend
  let astError = null

  if (frontendAvailable) {
    astTool = `${frontend} -Xclang -ast-dump`
    try {
      const astResult = await runTool(frontend, [
        standardFlag,
        '-fno-color-diagnostics',
        '-Xclang', '-ast-dump',
        '-fsyntax-only',
        containerSource,
      ], workspace.rootPath, { timeoutMs: PROCESS_LIMITS.analysisTimeoutMs })
      ast = extractClangAst(astResult.stdout)
      if (astResult.exitCode !== 0 && !ast.available) {
        astError = astResult.stderr || 'Clang did not return an AST.'
      }
    } catch (error) {
      astError = error.message
      if (error.code === 'OUTPUT_LIMIT_EXCEEDED') {
        astTool = `${frontend} -Xclang -ast-dump-filter main (filtered AST)`
        try {
          const filteredResult = await runTool(frontend, [
            standardFlag,
            '-fno-color-diagnostics',
            '-Xclang', '-ast-dump',
            '-Xclang', '-ast-dump-filter',
            '-Xclang', 'main',
            '-fsyntax-only',
            containerSource,
          ], workspace.rootPath, { timeoutMs: PROCESS_LIMITS.analysisTimeoutMs })
          ast = extractClangAst(filteredResult.stdout, { filtered: true })
          astError = ast.available
            ? null
            : filteredResult.stderr || 'Clang did not emit a declaration matching the AST filter.'
        } catch (filteredError) {
          astError = filteredError.message
        }
      }
    }
  }

  const parseErrors = diagnostics.errors.filter(isNativeSyntaxDiagnostic)
  const hasUnclassifiedFailure = validation.exitCode !== 0
    && diagnostics.errors.length === 0
    && !ast.available
  const failed = parseErrors.length > 0 || hasUnclassifiedFailure
  const errors = [...parseErrors]
  if (hasUnclassifiedFailure) {
    errors.push({ message: 'The compiler frontend rejected the source; no AST was available.' })
  }
  const output = [
    `Syntax diagnostics from ${compiler}:`,
    diagnostics.raw.trim() || 'No compiler diagnostics.',
    ast.available
      ? `\nAST from ${astTool} (${ast.nodeCount} counted nodes; this is an AST, not a concrete parse tree):\n${ast.text}`
      : `\nAST unavailable${astError ? `: ${astError}` : '.'}`,
  ].join('\n')

  return {
    result: phaseResult({
      phaseId: 'syntax_analysis',
      language,
      status: failed ? 'failed' : 'completed',
      tool: `${compiler} syntax diagnostics${ast.available ? ` + ${astTool}` : ''}`,
      summary: failed
        ? 'The compiler frontend reported syntax errors.'
        : 'Syntax validation ran; semantic diagnostics may also be integrated in the compiler output.',
      data: {
        compilerExitCode: validation.exitCode,
        diagnostics: diagnostics.diagnostics,
        ast: {
          available: ast.available,
          kind: ast.kind,
          nodeCount: ast.nodeCount,
          limitation: ast.available
            ? ast.kind === 'Clang declaration-filtered AST dump'
              ? 'This is a declaration-filtered partial AST, not a complete AST or concrete parse tree.'
              : 'Clang AST output is not a concrete parse tree.'
            : 'No AST was emitted by Clang.',
        },
        integratedSemanticDiagnostics: diagnostics.errors.filter((item) => !isNativeSyntaxDiagnostic(item)),
      },
      errors,
      warnings: diagnostics.warnings,
      outputText: output,
    }),
    diagnostics,
    parserErrors: errors,
    failed,
  }
}

export async function analyzeJavaSyntax({ workspace, filename }) {
  let result
  try {
    result = await runTool('javac', [
      '-proc:none',
      '-Xlint:all',
      '-XDrawDiagnostics',
      '-d', '/workspace/artifacts/classes',
      `/workspace/source/${filename}`,
    ], workspace.rootPath, { timeoutMs: PROCESS_LIMITS.analysisTimeoutMs })
  } catch (error) {
    const diagnostics = formatJavacDiagnostics(error.stderr || '')
    const failure = { message: error.message, diagnosticCode: error.code || 'JAVAC_FAILED' }
    return {
      result: phaseResult({
        phaseId: 'syntax_analysis',
        language: 'java',
        status: 'failed',
        tool: 'javac -proc:none -Xlint:all -XDrawDiagnostics',
        summary: 'javac syntax checking could not complete within the analysis limits.',
        data: {
          compilerExitCode: error.exitCode,
          diagnostics: diagnostics.diagnostics,
          ast: { available: false, kind: null, limitation: 'javac does not emit a parse tree or AST using this configured command.' },
          integratedSemanticDiagnostics: [],
          errorCode: failure.diagnosticCode,
        },
        errors: [...diagnostics.errors, failure],
        outputText: `javac -XDrawDiagnostics:\n${diagnostics.raw.trim() || 'No compiler diagnostics.'}\n${error.message}`,
      }),
      diagnostics,
      parserErrors: [...diagnostics.errors, failure],
      failed: true,
      compilationResult: {
        exitCode: error.exitCode,
        stdout: error.stdout || '',
        stderr: error.stderr || '',
      },
    }
  }
  const diagnostics = formatJavacDiagnostics(result.stderr)
  const parserErrors = diagnostics.errors.filter(isJavaSyntaxDiagnostic)
  const failed = parserErrors.length > 0
    || (result.exitCode !== 0 && diagnostics.errors.length === 0)
  const output = [
    'javac -XDrawDiagnostics:',
    diagnostics.raw.trim() || 'No compiler diagnostics.',
    '\nAST / parse tree: not available through the configured javac command.',
  ].join('\n')

  return {
    result: phaseResult({
      phaseId: 'syntax_analysis',
      language: 'java',
      status: failed ? 'failed' : 'completed',
      tool: 'javac -proc:none -Xlint:all -XDrawDiagnostics',
      summary: failed
        ? 'javac reported parser/syntax diagnostics.'
        : 'javac syntax checking ran; javac diagnostics also include semantic/type checking.',
      data: {
        compilerExitCode: result.exitCode,
        diagnostics: diagnostics.diagnostics,
        ast: { available: false, kind: null, limitation: 'javac does not emit a parse tree or AST using this configured command.' },
        integratedSemanticDiagnostics: diagnostics.errors.filter((item) => !parserErrors.includes(item)),
      },
      errors: parserErrors,
      warnings: diagnostics.warnings,
      outputText: output,
    }),
    diagnostics,
    parserErrors,
    failed,
    compilationResult: result,
  }
}
