export function errorResponse(code, message, details) {
  const error = { code, message }
  if (details !== undefined) error.details = details
  return { success: false, error, message }
}

export function compilerResponse({
  success,
  language,
  compilationStatus,
  compilationErrors = '',
  logs = '',
  artifact = null,
}) {
  return {
    success,
    detectedLanguage: language.label,
    language: language.id,
    compilationStatus,
    compilationErrors,
    logs,
    artifact,
  }
}
