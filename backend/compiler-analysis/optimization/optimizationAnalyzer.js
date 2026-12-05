import path from 'node:path'
import { C_FLAGS, CPP_FLAGS, OPTIMIZATION_LEVELS, PROCESS_LIMITS } from '../../config/compilerConfig.js'
import { findGeneratedFiles, readTextFile } from '../../utils/fileManager.js'
import { runTool } from '../../utils/processRunner.js'
import { phaseResult, unavailablePhase } from '../phaseResult.js'
import { formatNativeOptimization } from './optimizationFormatter.js'

export async function analyzeNativeOptimization({
  language,
  compiler,
  workspace,
  filename,
  optimizationLevel,
  originalFile,
}) {
  if (!OPTIMIZATION_LEVELS.includes(optimizationLevel)) {
    throw new TypeError('Unsupported optimization level.')
  }
  const baseFlags = (language === 'cpp' ? CPP_FLAGS : C_FLAGS)
    .filter((flag) => !flag.startsWith('-O') && !flag.startsWith('-std='))
  const reportPath = '/workspace/outputs/optimization_report.txt'
  let result
  try {
    result = await runTool(compiler, [
      ...baseFlags,
      language === 'cpp' ? '-std=c++20' : '-std=c17',
      `-${optimizationLevel}`,
      '-fopt-info-optimized=' + reportPath,
      '-fdump-tree-optimized',
      '-c',
      `/workspace/source/${filename}`,
      '-o', '/workspace/artifacts/optimized.o',
    ], workspace.rootPath, { timeoutMs: PROCESS_LIMITS.analysisTimeoutMs })
  } catch (error) {
    return phaseResult({
      phaseId: 'code_optimization',
      language,
      status: 'failed',
      tool: `${compiler} -${optimizationLevel} optimization dumps`,
      summary: 'Optimization analysis failed or exceeded its output/time limit.',
      data: { optimizationLevel, errorCode: error.code || 'OPTIMIZATION_EXTRACTION_FAILED' },
      errors: [error.message],
    })
  }

  if (result.exitCode !== 0) {
    return phaseResult({
      phaseId: 'code_optimization',
      language,
      status: 'failed',
      tool: `${compiler} -${optimizationLevel} -fopt-info-optimized -fdump-tree-optimized`,
      summary: 'The compiler could not produce optimization output.',
      data: { optimizationLevel, compilerExitCode: result.exitCode },
      errors: [result.stderr || 'Optimization extraction failed.'],
      outputText: result.stderr,
    })
  }

  let report
  let optimizedRepresentation
  try {
    const reportFiles = await findGeneratedFiles(workspace, (file) => path.basename(file) === 'optimization_report.txt')
    const optimizedFiles = await findGeneratedFiles(workspace, (file) =>
      /\.optimized(?:\.|$)/.test(path.basename(file)))
    report = (await Promise.all(reportFiles.map(readTextFile))).join('\n')
    optimizedRepresentation = (await Promise.all(optimizedFiles.map(readTextFile))).join('\n')
  } catch (error) {
    return phaseResult({
      phaseId: 'code_optimization',
      language,
      status: 'failed',
      tool: `${compiler} -${optimizationLevel} optimization dumps`,
      summary: 'Compiler optimization output exceeded the analysis limit or could not be read.',
      data: { optimizationLevel, errorCode: error.code || 'OPTIMIZATION_READ_FAILED' },
      errors: [error.message],
    })
  }
  if (!report.trim() && !optimizedRepresentation.trim()) {
    return unavailablePhase({
      phaseId: 'code_optimization',
      language,
      tool: `${compiler} -${optimizationLevel} optimization dumps`,
      summary: `No optimization report or optimized representation was emitted at -${optimizationLevel}.`,
      reason: 'GCC produced neither an optimized-pass report nor an optimized GIMPLE dump for this input.',
      data: { optimizationLevel, originalRepresentation: originalFile || null },
    })
  }
  const outputText = formatNativeOptimization({
    compiler,
    level: optimizationLevel,
    report,
    optimizedRepresentation,
    originalFile,
  })
  if (Buffer.byteLength(outputText, 'utf8') > PROCESS_LIMITS.outputBytes) {
    return phaseResult({
      phaseId: 'code_optimization',
      language,
      status: 'failed',
      tool: `${compiler} -${optimizationLevel} optimization dumps`,
      summary: 'Compiler output exceeded the analysis response limit.',
      data: { optimizationLevel },
      errors: [`Optimization output exceeded ${PROCESS_LIMITS.outputBytes} bytes.`],
    })
  }
  return phaseResult({
    phaseId: 'code_optimization',
    language,
    status: 'completed',
    tool: `${compiler} -${optimizationLevel} -fopt-info-optimized -fdump-tree-optimized`,
    summary: 'Extracted compiler-emitted optimization report and/or optimized GIMPLE.',
    data: {
      optimizationLevel,
      reportAvailable: Boolean(report.trim()),
      optimizedRepresentationAvailable: Boolean(optimizedRepresentation.trim()),
      optimizationReport: report.trim() || null,
      optimizedRepresentation: optimizedRepresentation.trim() || null,
      originalRepresentationFile: originalFile || null,
    },
    warnings: report.trim() ? [] : [{
      message: 'No optimized-pass report was emitted; optimized GIMPLE is shown where available.',
    }],
    outputText,
  })
}

export function unavailableJavaOptimization() {
  return unavailablePhase({
    phaseId: 'code_optimization',
    language: 'java',
    tool: 'javac / JVM',
    summary: 'No Java compile-time optimization dump or JVM JIT trace was captured.',
    reason: 'javac bytecode generation is separate from runtime JVM JIT optimization; JIT activity is not instrumented by this analysis request.',
    data: {
      javacOptimizationLevel: 'not applicable',
      jvmJit: 'not captured',
    },
  })
}
