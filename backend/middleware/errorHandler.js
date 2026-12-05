import { AppError } from '../utils/appError.js'
import { ProcessExecutionError } from '../utils/processRunner.js'
import { errorResponse } from '../utils/responseFormatter.js'

export function notFoundHandler(req, res) {
  res.status(404).json(errorResponse('NOT_FOUND', 'API route not found.'))
}

export function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error)

  if (error instanceof AppError) {
    return res.status(error.status).json(errorResponse(error.code, error.message, error.details))
  }
  if (error instanceof ProcessExecutionError) {
    const status = error.code === 'PROCESS_TIMEOUT' ? 504
      : error.code === 'OUTPUT_LIMIT_EXCEEDED' ? 413
        : 503
    return res.status(status).json(errorResponse(error.code, error.message, {
      stdout: error.stdout,
      stderr: error.stderr,
      durationMs: error.durationMs,
    }))
  }
  if (error.type === 'entity.too.large') {
    return res.status(413).json(errorResponse('REQUEST_TOO_LARGE', 'Request body exceeds the allowed size.'))
  }
  if (error.type === 'entity.parse.failed') {
    return res.status(400).json(errorResponse('INVALID_JSON', 'Request body must contain valid JSON.'))
  }

  console.error('Unhandled backend error:', error)
  return res.status(500).json(errorResponse('INTERNAL_ERROR', 'An internal backend error occurred.'))
}