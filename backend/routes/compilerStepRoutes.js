import { Router } from 'express'
import { compilerStepController } from '../controllers/compilerStepController.js'
import { rateLimiter } from '../middleware/rateLimiter.js'
import { validateCodeRequest } from '../middleware/validateRequest.js'

const router = Router()
router.post('/compiler-steps', rateLimiter, validateCodeRequest({ allowOptimizationLevel: true }), compilerStepController)

export default router
