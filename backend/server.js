import express from 'express'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { environment } from './config/environment.js'
import { PROCESS_LIMITS } from './config/compilerConfig.js'
import artifactRoutes from './routes/artifactRoutes.js'
import compileRoutes from './routes/compileRoutes.js'
import compilerStepRoutes from './routes/compilerStepRoutes.js'
import healthRoutes from './routes/healthRoutes.js'
import runRoutes from './routes/runRoutes.js'
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js'
import { cleanupExpiredArtifacts } from './services/artifactService.js'
import { judge0Configured } from './services/judge0Service.js'
import { cleanupExpiredWorkspaces, initializeWorkspaceRoot } from './services/workspaceService.js'
import { scheduleCleanup } from './utils/cleanup.js'

export function createApp() {
  const app = express()
  app.disable('x-powered-by')
  app.set('trust proxy', environment.trustProxy)
  app.use((req, res, next) => {
    const origin = req.get('origin')
    if (origin && !environment.corsOrigins.includes(origin)) {
      return res.status(403).json({
        success: false,
        error: { code: 'ORIGIN_NOT_ALLOWED', message: 'This origin is not allowed.' },
        message: 'This origin is not allowed.',
      })
    }
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin)
      res.setHeader('Vary', 'Origin')
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    }
    if (req.method === 'OPTIONS') return res.status(204).end()
    next()
  })
  app.use(express.json({
    limit: `${PROCESS_LIMITS.sourceBytes + PROCESS_LIMITS.stdinBytes + 16 * 1024}b`,
    strict: true,
  }))
  app.use('/api', healthRoutes)
  app.use('/api', compileRoutes)
  app.use('/api', runRoutes)
  app.use('/api', compilerStepRoutes)
  app.use('/api', artifactRoutes)
  app.use(notFoundHandler)
  app.use(errorHandler)
  return app
}

function logConfiguration() {
  const { production, toolchainMode, executionProvider, corsOrigins, judge0, workspaceRoot } = environment
  console.log(`Mode: ${environment.nodeEnvironment}; toolchain: ${toolchainMode}; execution: ${executionProvider}`)
  console.log(`Allowed browser origins: ${corsOrigins.length ? corsOrigins.join(', ') : '(none)'}`)
  console.log(`Workspaces: ${workspaceRoot}`)
  if (executionProvider === 'judge0') {
    // Never log the key itself.
    console.log(`Judge0: ${judge0Configured() ? judge0.apiUrl : '(JUDGE0_API_URL not set)'}; key ${judge0.apiKey ? 'set' : 'not set'}`)
  }
  if (executionProvider === 'browser') {
    const { timeLimitMs, maxOutputBytes, memoryLimitMb } = environment.browserExecution
    console.log(`Browser execution: programs are compiled here and run in visitors' browsers (limits: ${timeLimitMs} ms, ${maxOutputBytes} bytes of output, ${memoryLimitMb} MiB); wasi-sdk: ${environment.wasiSdkPath}`)
  }
  console.log(`Compiler time limits: compile ${environment.compileTimeoutMs} ms, analysis ${environment.analysisTimeoutMs} ms, tool check ${environment.toolProbeTimeoutMs} ms`)
  if (production && !corsOrigins.length) {
    console.warn('WARNING: no FRONTEND_URL/CORS_ORIGINS configured; browsers cannot call this API.')
  }
  if (executionProvider === 'judge0' && !judge0Configured()) {
    console.warn('WARNING: EXECUTION_PROVIDER=judge0 but JUDGE0_API_URL is not set; /api/run will return 503.')
  }
  if (production && executionProvider === 'docker') {
    console.warn('WARNING: EXECUTION_PROVIDER=docker needs a local Docker daemon; use browser (or judge0) in the cloud.')
  }
}

export async function startServer() {
  await initializeWorkspaceRoot()
  const stopCleanup = scheduleCleanup(async () => {
    await cleanupExpiredArtifacts()
    await cleanupExpiredWorkspaces()
  }, 60_000)
  const server = createApp()
  return new Promise((resolve, reject) => {
    const listener = server.listen(environment.port, environment.host)
    listener.once('error', (error) => {
      stopCleanup()
      reject(error.code === 'EADDRINUSE'
        ? new Error(`Port ${environment.port} on ${environment.host} is already in use.`)
        : error)
    })
    listener.once('listening', () => {
      console.log(`CodeCompileX backend listening at http://${environment.host}:${environment.port}`)
      logConfiguration()
      resolve(listener)
    })
    listener.once('close', stopCleanup)
  })
}

const invokedPath = process.argv[1]
if (invokedPath && fileURLToPath(import.meta.url) === path.resolve(invokedPath)) {
  startServer().then((server) => {
    // Railway (and other platforms) stop containers with SIGTERM: finish in-flight requests first.
    const shutdown = (signal) => {
      console.log(`${signal} received; closing the server.`)
      server.close(() => process.exit(0))
      setTimeout(() => process.exit(0), 10_000).unref()
    }
    process.once('SIGTERM', () => shutdown('SIGTERM'))
    process.once('SIGINT', () => shutdown('SIGINT'))
  }).catch((error) => {
    console.error('Unable to start CodeCompileX backend:', error.message)
    process.exit(1)
  })
  process.on('unhandledRejection', (reason) => {
    console.error('Unhandled promise rejection:', reason)
  })
}