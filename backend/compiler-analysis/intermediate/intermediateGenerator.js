import path from 'node:path'
import { C_FLAGS, CPP_FLAGS, PROCESS_LIMITS } from '../../config/compilerConfig.js'
import { findGeneratedFiles, readTextFile } from '../../utils/fileManager.js'
import { runTool } from '../../utils/processRunner.js'
import { phaseResult, unavailablePhase } from '../phaseResult.js'
import { formatGimple, formatJavaBytecode } from './irFormatter.js'
import { findJavaClass } from '../code-generation/javaArtifacts.js'

export async function generateNativeIntermediate({ language, compiler, workspace, filename }) {
  const source = `/workspace/source/${filename}`
  const baseFlags = (language === 'cpp' ? CPP_FLAGS : C_FLAGS)
    .filter((flag) => !flag.startsWith('-O') && !flag.startsWith('-std='))
  let result
  try {
    result = await runTool(compiler, [
      ...baseFlags,
      language === 'cpp' ? '-std=c++20' : '-std=c17',
      '-O0',
      '-fdump-tree-gimple',
      '-c',
      source,
      '-o', '/workspace/artifacts/intermediate.o',
    ], workspace.rootPath, { timeoutMs: PROCESS_LIMITS.analysisTimeoutMs })
  } catch (error) {
    return phaseResult({
      phaseId: 'intermediate_code',
      language,
      status: 'failed',
      tool: `${compiler} -fdump-tree-gimple`,
      summary: 'GCC could not complete intermediate representation extraction.',
      data: { errorCode: error.code || 'IR_EXTRACTION_FAILED', stage: 'GIMPLE' },
      errors: [error.message],
    })
  }

  if (result.exitCode !== 0) {
    return phaseResult({
      phaseId: 'intermediate_code',
      language,
      status: 'failed',
      tool: `${compiler} -fdump-tree-gimple`,
      summary: 'GCC could not generate the requested GIMPLE representation.',
      data: { compilerExitCode: result.exitCode, stage: 'GIMPLE' },
      errors: [result.stderr || 'Intermediate representation generation failed.'],
      outputText: result.stderr,
    })
  }

  let files
  let representation
  try {
    files = await findGeneratedFiles(workspace, (file) => file.endsWith('.gimple'))
    representation = (await Promise.all(files.map(readTextFile))).join('\n')
  } catch (error) {
    return phaseResult({
      phaseId: 'intermediate_code',
      language,
      status: 'failed',
      tool: `${compiler} -fdump-tree-gimple`,
      summary: 'GIMPLE output exceeded the analysis limit or could not be read.',
      data: { errorCode: error.code || 'IR_READ_FAILED', stage: 'GIMPLE' },
      errors: [error.message],
    })
  }
  if (!representation) {
    return unavailablePhase({
      phaseId: 'intermediate_code',
      language,
      tool: `${compiler} -fdump-tree-gimple`,
      summary: 'Compilation succeeded but the toolchain produced no GIMPLE dump.',
      reason: 'No matching .gimple dump file was emitted.',
      data: { compilerExitCode: result.exitCode, stage: 'GIMPLE' },
    })
  }
  return phaseResult({
    phaseId: 'intermediate_code',
    language,
    status: 'completed',
    tool: `${compiler} -fdump-tree-gimple`,
    summary: 'Extracted the actual GCC GIMPLE intermediate representation.',
    data: {
      representation: 'GIMPLE',
      compiler: compiler,
      optimizationLevel: 'O0',
      dumpFiles: files.map((file) => path.basename(file)),
      temporaryValues: 'GCC-generated SSA temporaries are preserved when present in the dump.',
    },
    outputText: formatGimple({ compiler, optimizationLevel: 'O0', representation }),
  })
}

export async function generateJavaIntermediate({ workspace, filename }) {
  let javaClass
  try {
    javaClass = await findJavaClass(workspace, filename)
  } catch (error) {
    return phaseResult({
      phaseId: 'intermediate_code',
      language: 'java',
      status: 'failed',
      tool: 'javap -c -p',
      summary: 'Generated Java class files could not be located for inspection.',
      data: { errorCode: error.code || 'CLASS_FILE_READ_FAILED' },
      errors: [error.message],
    })
  }
  if (!javaClass) {
    return unavailablePhase({
      phaseId: 'intermediate_code',
      language: 'java',
      tool: 'javap -c -p',
      summary: 'No generated class file is available to inspect.',
      reason: 'javac did not emit a matching top-level class file.',
    })
  }
  let result
  try {
    result = await runTool('javap', [
      '-c', '-p',
      '-classpath', '/workspace/artifacts/classes',
      javaClass.className,
    ], workspace.rootPath, { timeoutMs: PROCESS_LIMITS.analysisTimeoutMs })
  } catch (error) {
    return phaseResult({
      phaseId: 'intermediate_code',
      language: 'java',
      status: 'failed',
      tool: 'javap -c -p',
      summary: 'The generated Java bytecode could not be inspected within the analysis limits.',
      data: { className: javaClass.className, errorCode: error.code || 'BYTECODE_INSPECTION_FAILED' },
      errors: [error.message],
    })
  }
  if (result.exitCode !== 0) {
    return phaseResult({
      phaseId: 'intermediate_code',
      language: 'java',
      status: 'failed',
      tool: 'javap -c -p',
      summary: 'javap could not disassemble the generated JVM class.',
      data: { className: javaClass.className },
      errors: [result.stderr || 'Bytecode disassembly failed.'],
    })
  }
  return phaseResult({
    phaseId: 'intermediate_code',
    language: 'java',
    status: 'completed',
    tool: 'javap -c -p',
    summary: 'Inspected javac-generated bytecode as Java’s compiler-to-VM representation.',
    data: {
      representation: 'JVM class-file bytecode',
      className: javaClass.className,
      classFile: javaClass.name,
      limitation: 'This is target bytecode, not javac internal IR or native machine code.',
    },
    outputText: formatJavaBytecode({
      className: javaClass.className,
      disassembly: result.stdout,
      stage: 'JVM bytecode / compiler-to-VM representation',
    }),
  })
}
