import path from 'node:path'
import { C_FLAGS, CPP_FLAGS, OPTIMIZATION_LEVELS, PROCESS_LIMITS } from '../../config/compilerConfig.js'
import { findGeneratedFiles, readTextFile } from '../../utils/fileManager.js'
import { runTool } from '../../utils/processRunner.js'
import { phaseResult, unavailablePhase } from '../phaseResult.js'
import { findJavaClass, javaClassArtifact } from './javaArtifacts.js'
import { formatJavaCode, formatNativeAssembly } from './artifactFormatter.js'

export async function generateNativeCode({ language, compiler, workspace, filename, optimizationLevel }) {
  if (!OPTIMIZATION_LEVELS.includes(optimizationLevel)) throw new TypeError('Unsupported optimization level.')
  const source = `/workspace/source/${filename}`
  const baseFlags = (language === 'cpp' ? CPP_FLAGS : C_FLAGS)
    .filter((flag) => !flag.startsWith('-O') && !flag.startsWith('-std='))
  const standardFlag = language === 'cpp' ? '-std=c++20' : '-std=c17'
  const [assemblyResult, objectResult, targetResult] = await Promise.all([
    attemptTool(compiler, [
      ...baseFlags, standardFlag, `-${optimizationLevel}`, '-S',
      source, '-o', '/workspace/outputs/generated.s',
    ], workspace.rootPath),
    attemptTool(compiler, [
      ...baseFlags, standardFlag, `-${optimizationLevel}`, '-c',
      source, '-o', '/workspace/artifacts/generated.o',
    ], workspace.rootPath),
    attemptTool(compiler, ['-dumpmachine'], workspace.rootPath, 4_096),
  ])
  const target = targetResult.exitCode === 0 ? targetResult.stdout.trim() : null
  if (assemblyResult.exitCode !== 0) {
    return phaseResult({
      phaseId: 'code_generation',
      language,
      status: 'failed',
      tool: `${compiler} -S -${optimizationLevel}`,
      summary: 'Assembly generation failed.',
      data: {
        targetArchitecture: target,
        optimizationLevel,
        errorCode: assemblyResult.errorCode,
      },
      errors: [assemblyResult.stderr || 'Compiler did not generate assembly.'],
      outputText: assemblyResult.stderr,
    })
  }

  let assembly = ''
  try {
    const assemblyFiles = await findGeneratedFiles(workspace, (file) => path.basename(file) === 'generated.s')
    assembly = assemblyFiles.length ? await readTextFile(assemblyFiles[0]) : ''
  } catch (error) {
    return phaseResult({
      phaseId: 'code_generation',
      language,
      status: 'failed',
      tool: `${compiler} -S -${optimizationLevel}`,
      summary: 'Generated assembly exceeded the output limit or could not be read.',
      data: { targetArchitecture: target, optimizationLevel, errorCode: error.code },
      errors: [error.message],
    })
  }
  if (!assembly) {
    return unavailablePhase({
      phaseId: 'code_generation',
      language,
      tool: `${compiler} -S -${optimizationLevel}`,
      summary: 'The compiler command succeeded but emitted no assembly file.',
      reason: 'Expected generated.s was not found in the session workspace.',
      data: { targetArchitecture: target, optimizationLevel },
    })
  }

  const artifacts = objectResult.exitCode === 0
    ? [{
      path: path.join(workspace.artifactsPath, 'generated.o'),
      name: 'program.o',
      type: 'object-file',
    }]
    : []
  return phaseResult({
    phaseId: 'code_generation',
    language,
    status: 'completed',
    tool: `${compiler} -S and -c -${optimizationLevel}`,
    summary: 'Generated target assembly and attempted an object-file build.',
    data: {
      targetArchitecture: target,
      optimizationLevel,
      assemblyFile: 'generated.s',
      objectFileAvailable: objectResult.exitCode === 0,
      objectDiagnostics: objectResult.exitCode === 0 ? '' : objectResult.stderr,
      targetReportAvailable: targetResult.exitCode === 0,
    },
    warnings: [
      ...(objectResult.exitCode === 0 ? [] : [{
        message: `Assembly is available; object-file generation failed: ${objectResult.stderr || 'compiler error'}`,
      }]),
      ...(targetResult.exitCode === 0 ? [] : [{ message: 'Compiler did not report a target triple.' }]),
    ],
    outputText: formatNativeAssembly({ compiler, target, level: optimizationLevel, assembly }),
    artifacts,
  })
}

export async function generateJavaCode({ workspace, filename }) {
  let javaClass
  try {
    javaClass = await findJavaClass(workspace, filename)
  } catch (error) {
    return phaseResult({
      phaseId: 'code_generation',
      language: 'java',
      status: 'failed',
      tool: 'javac class output',
      summary: 'Generated Java class files could not be located.',
      data: { errorCode: error.code || 'CLASS_FILE_READ_FAILED' },
      errors: [error.message],
    })
  }
  if (!javaClass) {
    return unavailablePhase({
      phaseId: 'code_generation',
      language: 'java',
      tool: 'javac + javap -c -p',
      summary: 'No generated class file is available.',
      reason: 'javac did not emit a matching class file.',
    })
  }
  const disassembly = await attemptTool('javap', [
    '-c', '-p',
    '-classpath', '/workspace/artifacts/classes',
    javaClass.className,
  ], workspace.rootPath)
  if (disassembly.exitCode !== 0) {
    return phaseResult({
      phaseId: 'code_generation',
      language: 'java',
      status: 'failed',
      tool: 'javap -c -p',
      summary: 'Generated JVM bytecode could not be disassembled.',
      data: { className: javaClass.className, errorCode: disassembly.errorCode },
      errors: [disassembly.stderr || 'javap failed.'],
    })
  }
  let artifact
  try {
    artifact = await javaClassArtifact(workspace, filename)
  } catch (error) {
    return phaseResult({
      phaseId: 'code_generation',
      language: 'java',
      status: 'failed',
      tool: 'javac class output',
      summary: 'The generated Java class artifact could not be registered.',
      data: { className: javaClass.className, errorCode: error.code },
      errors: [error.message],
    })
  }
  return phaseResult({
    phaseId: 'code_generation',
    language: 'java',
    status: 'completed',
    tool: 'javac class output inspected by javap -c -p',
    summary: 'Generated JVM class bytecode; this is not native machine code.',
    data: {
      className: javaClass.className,
      classFile: javaClass.name,
      representation: 'JVM class-file bytecode disassembly',
      nativeMachineCode: false,
    },
    outputText: formatJavaCode({ className: javaClass.className, disassembly: disassembly.stdout }),
    artifacts: artifact ? [artifact] : [],
  })
}

async function attemptTool(tool, args, workspacePath, maxOutputBytes = PROCESS_LIMITS.outputBytes) {
  try {
    return await runTool(tool, args, workspacePath, {
      timeoutMs: PROCESS_LIMITS.analysisTimeoutMs,
      maxOutputBytes,
    })
  } catch (error) {
    return {
      exitCode: null,
      stdout: '',
      stderr: error.message,
      errorCode: error.code || 'PROCESS_FAILED',
    }
  }
}

