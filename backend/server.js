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

export async function startServer() {
  await initializeWorkspaceRoot()
  const stopCleanup = scheduleCleanup(async () => {
    await cleanupExpiredArtifacts()
    await cleanupExpiredWorkspaces()
  }, 60_000)
  const server = createApp().listen(environment.port, '127.0.0.1', () => {
    console.log(`UniCompiler backend listening at http://127.0.0.1:${environment.port}`)
  })
  server.once('close', stopCleanup)
  return server
}

const invokedPath = process.argv[1]
if (invokedPath && fileURLToPath(import.meta.url) === path.resolve(invokedPath)) {
  startServer().catch((error) => {
    console.error('Unable to start UniCompiler backend:', error.message)
    process.exitCode = 1
  })
}