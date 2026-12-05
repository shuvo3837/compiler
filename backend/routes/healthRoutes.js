import { Router } from 'express'
import { executionHealthController, healthController, liveController } from '../controllers/healthController.js'

const router = Router()
// Liveness for the platform health check: no compiler or network calls.
router.get('/health/live', liveController)
// Full status: backend, compiler toolchain and execution provider configuration.
router.get('/health', healthController)
// Live execution-provider check (contacts Judge0; cached for 10 minutes).
router.get('/health/execution', executionHealthController)

export default router
