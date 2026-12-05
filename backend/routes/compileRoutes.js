import { Router } from 'express'
import { compileController } from '../controllers/compileController.js'
import { rateLimiter } from '../middleware/rateLimiter.js'
import { validateCodeRequest } from '../middleware/validateRequest.js'

const router = Router()
router.post('/compile', rateLimiter, validateCodeRequest(), compileController)

export default router