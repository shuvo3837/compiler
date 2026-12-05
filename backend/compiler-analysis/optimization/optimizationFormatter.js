export function formatNativeOptimization({
  compiler,
  level,
  report,
  optimizedRepresentation,
  originalFile,
}) {
  const parts = [
    `Compiler: ${compiler}`,
    `Optimization level: -${level}`,
    `Baseline representation: ${originalFile || 'not available'}`,
    '',
    'Compiler optimization report:',
    report.trim() || 'GCC emitted no optimized-pass report for this input and level.',
    '',
    `Optimized GIMPLE (-${level}):`,
    optimizedRepresentation.trim() || 'GCC emitted no optimized GIMPLE dump.',
  ]
  return parts.join('\n')
}
