import { z } from 'zod'
import { OPTIMIZATION_LEVELS, PROCESS_LIMITS } from '../config/compilerConfig.js'
import { detectLanguage } from '../services/languageDetector.js'
import { AppError } from '../utils/appError.js'

const SAFE_FILENAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/
const requestSchema = z.object({
  filename: z.string().regex(SAFE_FILENAME),
  sourceCode: z.string(),
  stdin: z.string().optional(),
  optimizationLevel: z.enum(OPTIMIZATION_LEVELS).optional(),
}).passthrough()

export function validateCodeRequest({ allowStdin = false, allowOptimizationLevel = false } = {}) {
  return (req, res, next) => {
    const parsed = requestSchema.safeParse(req.body)
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      const code = issue?.path[0] === 'filename' ? 'INVALID_FILENAME'
        : issue?.path[0] === 'optimizationLevel' ? 'INVALID_OPTIMIZATION_LEVEL'
          : 'INVALID_REQUEST'
      const message = code === 'INVALID_FILENAME'
        ? 'filename must be a simple filename without directory separators or special path components.'
        : code === 'INVALID_OPTIMIZATION_LEVEL'
          ? 'optimizationLevel must be one of O0, O1, O2, or O3.'
          : 'Request must contain a string filename and sourceCode.'
      return next(new AppError(400, code, message))
    }
    const {
      filename,
      sourceCode,
      stdin: bodyStdin,
      optimizationLevel: requestedOptimizationLevel,
    } = parsed.data
    if (requestedOptimizationLevel !== undefined && !allowOptimizationLevel) {
      return next(new AppError(400, 'INVALID_OPTIMIZATION_LEVEL',
        'optimizationLevel is only accepted by /api/compiler-steps.'))
    }
    const language = detectLanguage(filename)
    if (!language) {
      return next(new AppError(400, 'UNSUPPORTED_EXTENSION',
        'Unsupported file extension. Use .c, .cpp, .cc, or .java.'))
    }
    if (typeof sourceCode !== 'string' || sourceCode.trim().length === 0) {
      return next(new AppError(400, 'EMPTY_SOURCE', 'sourceCode must be a non-empty string.'))
    }
    if (Buffer.byteLength(sourceCode, 'utf8') > PROCESS_LIMITS.sourceBytes) {
      return next(new AppError(413, 'SOURCE_TOO_LARGE',
        `sourceCode must not exceed ${PROCESS_LIMITS.sourceBytes} bytes.`))
    }

    let stdin = ''
    if (allowStdin && bodyStdin !== undefined) {
      if (Buffer.byteLength(bodyStdin, 'utf8') > PROCESS_LIMITS.stdinBytes) {
        return next(new AppError(413, 'STDIN_TOO_LARGE',
          `stdin must not exceed ${PROCESS_LIMITS.stdinBytes} bytes.`))
      }
      stdin = bodyStdin
    }

    req.validatedCode = {
      filename,
      sourceCode,
      language,
      stdin,
      optimizationLevel: allowOptimizationLevel ? requestedOptimizationLevel || 'O2' : null,
    }
    next()
  }
}
