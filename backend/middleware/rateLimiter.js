import { PROCESS_LIMITS } from '../config/compilerConfig.js'
import { AppError } from '../utils/appError.js'
import { environment } from '../config/environment.js'

const requestsByAddress = new Map()
const WINDOW_MS = 60_000
const MAX_REQUESTS_PER_WINDOW = environment.rateLimitPerMinute
let activeRequests = 0

export function rateLimiter(req, res, next) {
  const now = Date.now()
  const key = req.ip || req.socket.remoteAddress || 'unknown'
  let state = requestsByAddress.get(key)
  if (!state || state.resetAt <= now) {
    state = { count: 0, resetAt: now + WINDOW_MS }
    requestsByAddress.set(key, state)
  }
  state.count += 1
  if (state.count > MAX_REQUESTS_PER_WINDOW) {
    return next(new AppError(429, 'RATE_LIMITED', 'Too many compilation requests. Try again shortly.'))
  }
  if (activeRequests >= PROCESS_LIMITS.maxConcurrentRequests) {
    return next(new AppError(429, 'CONCURRENCY_LIMIT',
      'The backend is processing its maximum number of concurrent jobs.'))
  }

  activeRequests += 1
  let released = false
  const release = () => {
    if (released) return
    released = true
    activeRequests -= 1
  }
  res.once('finish', release)
  res.once('close', release)
  next()
}

setInterval(() => {
  const now = Date.now()
  for (const [key, state] of requestsByAddress) {
    if (state.resetAt <= now) requestsByAddress.delete(key)
  }
}, WINDOW_MS).unref()
