import { Router } from 'express'
import { runController } from '../controllers/runController.js'
import { rateLimiter } from '../middleware/rateLimiter.js'
import { validateCodeRequest } from '../middleware/validateRequest.js'

const router = Router()
router.post('/run', rateLimiter, validateCodeRequest({ allowStdin: true }), runController)

export default router
