export function formatNativeAssembly({ compiler, target, level, assembly }) {
  return [
    `Compiler: ${compiler}`,
    `Target architecture: ${target || 'compiler target not reported'}`,
    `Optimization level: -${level}`,
    'Output: compiler-generated assembly (not object-code bytes)',
    '',
    assembly,
  ].join('\n')
}

export function formatJavaCode({ className, disassembly }) {
  return [
    `Generated class: ${className}`,
    'Output: JVM bytecode, not native machine code.',
    '',
    disassembly,
  ].join('\n')
}
