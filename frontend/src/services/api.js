import axios from 'axios'

// Production builds get the backend address from VITE_API_BASE_URL (set in Vercel).
// VITE_API_URL is still read for older setups. Local development falls back to
// the local backend, which listens on 127.0.0.1.
const configuredBaseUrl = (import.meta.env.VITE_API_BASE_URL || import.meta.env.VITE_API_URL || '').replace(/\/+$/, '')
export const apiBaseUrl = configuredBaseUrl || (import.meta.env.DEV ? 'http://127.0.0.1:3001' : '')

const MISSING_CONFIGURATION = 'This deployment has no backend address configured (VITE_API_BASE_URL). The editor works, but code cannot be compiled or run.'

const api = axios.create({
  baseURL: apiBaseUrl || undefined,
  // A free-tier backend can be slow: it may wake from sleep, and a Judge0 queue
  // adds waiting time. Allow compile + queue + run.
  timeout: 120000,
  headers: { 'Content-Type': 'application/json' },
})

api.interceptors.request.use((config) => {
  if (!apiBaseUrl) {
    const error = new Error(MISSING_CONFIGURATION)
    error.code = 'ERR_NOT_CONFIGURED'
    throw error
  }
  return config
})

export const healthCheck = () => api.get('/api/health')
// Light check that only reports the execution provider (no compiler probing).
export const executionHealth = () => api.get('/api/health/execution')
export const compileCode = (filename, sourceCode) =>
  api.post('/api/compile', { filename, sourceCode })
export const runCode = (filename, sourceCode, stdin = '', { signal } = {}) =>
  api.post('/api/run', { filename, sourceCode, stdin }, { signal })
export const getCompilerSteps = (filename, sourceCode) =>
  api.post('/api/compiler-steps', { filename, sourceCode })

export function connectionError(error) {
  if (error.code === 'ERR_NOT_CONFIGURED') return MISSING_CONFIGURATION
  if (error.code === 'ERR_NETWORK') {
    return 'Cannot connect to the backend. The editor remains available, but compilation results cannot be retrieved.'
  }
  if (error.code === 'ERR_CANCELED') return 'The request was cancelled.'
  if (error.code === 'ECONNABORTED') return 'The backend did not respond in time. Try again shortly.'
  return error.response?.data?.message || error.message || 'The backend request failed.'
}
