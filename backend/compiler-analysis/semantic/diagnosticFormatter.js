function normalizeGccDiagnostic(diagnostic) {
  const caret = diagnostic.locations?.find((location) => location.caret)?.caret?.start
  return {
    severity: diagnostic.kind || 'note',
    message: diagnostic.message || '',
    line: caret?.line ?? null,
    column: caret?.column ?? null,
    option: diagnostic.option || null,
    raw: diagnostic,
  }
}

function parseGccJson(stderr) {
  const trimmed = stderr.trim()
  if (!trimmed.startsWith('[')) return null
  try {
    const records = JSON.parse(trimmed)
    if (!Array.isArray(records)) return null
    const diagnostics = []
    const visit = (record) => {
      diagnostics.push(normalizeGccDiagnostic(record))
      for (const child of record.children || []) visit(child)
    }
    records.forEach(visit)
    return diagnostics
  } catch {
    return null
  }
}

export function formatGccDiagnostics(stderr) {
  const parsed = parseGccJson(stderr)
  if (parsed) {
    return {
      diagnostics: parsed,
      errors: parsed.filter((item) => item.severity === 'error' || item.severity === 'fatal error'),
      warnings: parsed.filter((item) => item.severity === 'warning'),
      raw: stderr,
    }
  }
  return {
    ...formatTextDiagnostics(stderr),
    raw: stderr,
  }
}

export function formatJavacDiagnostics(stderr) {
  const diagnostics = []
  for (const line of stderr.split(/\r?\n/)) {
    const match = line.match(/^(.+?):(\d+):(?:(\d+):\s*)?(compiler\.(?:err|warn|misc)\.[^:]+)(?::\s*(.*))?$/)
    if (!match) continue
    const item = {
      severity: match[4].includes('.err.') ? 'error'
        : match[4].includes('.warn.') ? 'warning' : 'note',
      message: match[5] || match[4],
      diagnosticCode: match[4],
      line: Number(match[2]),
      column: match[3] ? Number(match[3]) : null,
      raw: line,
    }
    diagnostics.push(item)
  }
  if (!diagnostics.length) {
    const fallback = formatTextDiagnostics(stderr)
    return { ...fallback, raw: stderr }
  }
  return {
    diagnostics,
    errors: diagnostics.filter((item) => item.severity === 'error'),
    warnings: diagnostics.filter((item) => item.severity === 'warning'),
    raw: stderr,
  }
}

export function formatTextDiagnostics(text) {
  const diagnostics = []
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^(.*?):(\d+):(\d+):\s*(fatal error|error|warning|note):\s*(.*)$/i)
    if (!match) continue
    diagnostics.push({
      severity: match[4].toLowerCase(),
      message: match[5],
      line: Number(match[2]),
      column: Number(match[3]),
      raw: line,
    })
  }
  return {
    diagnostics,
    errors: diagnostics.filter((item) => item.severity === 'error' || item.severity === 'fatal error'),
    warnings: diagnostics.filter((item) => item.severity === 'warning'),
  }
}

const SYNTAX_DIAGNOSTIC = /\b(?:expected\b.*\b(?:before|after|end of input|expression|declaration|statement|identifier)\b|unexpected\b.*\b(?:token|character|end of input)\b|extraneous\b|unterminated\b|stray\b|missing terminating\b|invalid preprocessing directive\b)/i

const JAVA_SYNTAX_CODES = /(?:err\.(?:expected|illegal\.start\.of|premature\.eof|not\.stmt|unclosed|class\.expected|else\.without\.if|try\.without\.catch|or\.without\.catch|catch\.without\.try|finally\.without\.try|reached\.end\.of\.file))/i

export function isNativeSyntaxDiagnostic(diagnostic) {
  return SYNTAX_DIAGNOSTIC.test(diagnostic.message || '')
}

export function isJavaSyntaxDiagnostic(diagnostic) {
  return JAVA_SYNTAX_CODES.test(diagnostic.diagnosticCode || diagnostic.raw || diagnostic.message || '')
    || SYNTAX_DIAGNOSTIC.test(diagnostic.message || '')
}
