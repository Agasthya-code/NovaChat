import { Router } from 'express'
import { getSettings } from '../services/settings.js'

const router = Router()

// Open to everyone, because the sign-in page needs it too. It holds nothing private.
router.get('/', async (_req, res) => {
  res.json({ site: await getSettings() })
})

export default router
