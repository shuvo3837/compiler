import { getPhaseDescriptor } from './index.js'

const VALID_STATUSES = new Set(['pending', 'processing', 'completed', 'failed', 'not_available'])

export function phaseResult({
  phaseId,
  language,
  status,
  tool,
  summary,
  data = {},
  errors = [],
  warnings = [],
  outputText = '',
  artifacts = [],
}) {
  const descriptor = getPhaseDescriptor(phaseId)
  if (!descriptor) throw new TypeError(`Unknown compiler analysis phase: ${phaseId}`)
  if (!VALID_STATUSES.has(status)) throw new TypeError(`Invalid compiler analysis status: ${status}`)
  return {
    phase: descriptor.id,
    name: descriptor.name,
    status,
    available: status !== 'not_available' && status !== 'pending',
    language,
    tool,
    summary,
    data,
    errors,
    warnings,
    outputFile: outputText
      ? { filename: descriptor.outputFilename, content: outputText }
      : null,
    artifacts,
    content: outputText,
    error: errors.length
      ? errors.map((item) => typeof item === 'string' ? item : item.message).filter(Boolean).join('\n')
      : null,
  }
}

export function unavailablePhase({ phaseId, language, tool, summary, reason, data = {} }) {
  return phaseResult({
    phaseId,
    language,
    status: 'not_available',
    tool,
    summary,
    data: { ...data, reason },
  })
}
