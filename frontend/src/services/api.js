import axios from 'axios'

const api = axios.create({
  // The backend binds to 127.0.0.1 only; using the IPv4 address avoids a failed
  // IPv6 (::1) attempt when "localhost" resolves to IPv6 first.
  baseURL: import.meta.env.VITE_API_URL || 'http://127.0.0.1:3001',
  timeout: 30000,
  headers: { 'Content-Type': 'application/json' },
})

export const healthCheck = () => api.get('/api/health')
export const compileCode = (filename, sourceCode) =>
  api.post('/api/compile', { filename, sourceCode })
export const runCode = (filename, sourceCode) =>
  api.post('/api/run', { filename, sourceCode })
export const getCompilerSteps = (filename, sourceCode) =>
  api.post('/api/compiler-steps', { filename, sourceCode })

export function connectionError(error) {
  return error.code === 'ERR_NETWORK'
    ? 'Cannot connect to the backend. The editor remains available, but compilation results cannot be retrieved.'
    : error.response?.data?.message || error.message || 'The backend request failed.'
}
