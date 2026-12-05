import { Router } from 'express'
import { artifactController } from '../controllers/artifactController.js'

const router = Router()
router.get('/artifacts/:token', artifactController)

export default router
