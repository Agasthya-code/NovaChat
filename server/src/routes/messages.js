import { Router } from 'express'
import { authenticate } from '../middleware/auth.js'
import { listWaiting } from '../services/messages.js'

const router = Router()
router.use(authenticate)

// Messages sent while this user was away. The device saves them, then confirms
// with "message:received", and only then does the server delete its copies.
router.get('/waiting', async (req, res) => {
  res.json(await listWaiting(req.userId))
})

export default router
