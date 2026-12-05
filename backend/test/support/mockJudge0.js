// A stand-in for a Judge0 server used ONLY by tests. It follows the documented
// request/response shapes (https://ce.judge0.com/) but runs nothing: the
// "result" is chosen from markers in the submitted source. It is not Judge0.
//
// Standalone: node test/support/mockJudge0.js [port]
import http from 'node:http'
import { randomUUID } from 'node:crypto'
import { pathToFileURL } from 'node:url'

export const MOCK_JUDGE0_KEY = 'mock-judge0-key'
const b64 = (text) => Buffer.from(text, 'utf8').toString('base64')
const unb64 = (text) => (text ? Buffer.from(text, 'base64').toString('utf8') : '')

function outcome(submission) {
  const source = unb64(submission.source_code)
  const stdin = unb64(submission.stdin)
  if (source.includes('MOCK_COMPILE_ERROR')) {
    return { status: { id: 6, description: 'Compilation Error' }, compile_output: b64('main.c:1:1: error: mock compile error\n') }
  }
  if (source.includes('MOCK_TIMEOUT')) return { status: { id: 5, description: 'Time Limit Exceeded' }, time: '5.0' }
  if (source.includes('MOCK_CRASH')) {
    return { status: { id: 11, description: 'Runtime Error (NZEC)' }, exit_code: 3, stderr: b64('mock crash\n'), message: b64('Exited with error status 3') }
  }
  const kind = submission.additional_files ? 'multi-file' : `language ${submission.language_id}`
  return {
    status: { id: 3, description: 'Accepted' },
    stdout: b64(`mock ${kind} stdin=${JSON.stringify(stdin)}\n`),
    exit_code: 0,
    time: '0.012',
    wall_time: '0.05',
    memory: 4096,
  }
}

export function createMockJudge0({ key = MOCK_JUDGE0_KEY } = {}) {
  const submissions = new Map()
  const received = []
  const server = http.createServer((req, res) => {
    const send = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(body))
    }
    if (req.headers['x-auth-token'] !== key) return send(401, { error: 'Authentication failed.' })
    const url = new URL(req.url, 'http://mock')
    if (req.method === 'GET' && url.pathname === '/languages') {
      return send(200, [{ id: 50, name: 'C (GCC 9.2.0)' }, { id: 54, name: 'C++ (GCC 9.2.0)' },
        { id: 62, name: 'Java (OpenJDK 13.0.1)' }, { id: 89, name: 'Multi-file program' }])
    }
    if (req.method === 'POST' && url.pathname === '/submissions') {
      let body = ''
      req.on('data', (chunk) => { body += chunk })
      req.on('end', () => {
        const submission = JSON.parse(body)
        received.push(submission)
        const token = randomUUID()
        submissions.set(token, { polls: 0, result: outcome(submission) })
        send(201, { token })
      })
      return undefined
    }
    const match = url.pathname.match(/^\/submissions\/([\w-]+)$/)
    if (req.method === 'GET' && match && submissions.has(match[1])) {
      const entry = submissions.get(match[1])
      entry.polls += 1
      // First poll: still processing, like a real queue.
      return send(200, entry.polls === 1 ? { token: match[1], status: { id: 2, description: 'Processing' } } : { token: match[1], ...entry.result })
    }
    return send(404, { error: 'Not found' })
  })
  return { server, received }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.argv[2] || 4100)
  createMockJudge0().server.listen(port, '0.0.0.0', () => console.log(`Mock Judge0 on :${port} (key: ${MOCK_JUDGE0_KEY})`))
}
