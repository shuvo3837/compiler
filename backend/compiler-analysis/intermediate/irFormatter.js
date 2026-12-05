export function formatGimple({ compiler, optimizationLevel, representation }) {
  return [
    `Compiler: ${compiler}`,
    'IR: GCC GIMPLE (compiler-generated; not source-level three-address code)',
    `Compilation mode: ${optimizationLevel}`,
    '',
    representation,
  ].join('\n')
}

export function formatJavaBytecode({ className, disassembly, stage }) {
  return [
    `Class: ${className}`,
    'Representation: JVM bytecode disassembled by javap (not javac internal IR and not native machine code)',
    `Analysis stage: ${stage}`,
    '',
    disassembly,
  ].join('\n')
}
