import { Router } from 'express'
import { errorLimiter } from '../middleware/rateLimits.js'
import { recordError } from '../services/errors.js'
import { asText } from '../utils/validation.js'

const router = Router()

/** Only the kind of browser. The full text could help to recognise a person. */
function browserName(agent = '') {
  const system = /Android/.test(agent) ? 'Android' : /iPhone|iPad/.test(agent) ? 'iOS' : /Windows/.test(agent) ? 'Windows' : /Mac OS/.test(agent) ? 'macOS' : /Linux/.test(agent) ? 'Linux' : 'another system'
  const browser = agent.match(/(Edg|OPR|Firefox|Chrome|Version)\/(\d+)/g)?.at(-1)?.replace('Edg/', 'Edge/').replace('OPR/', 'Opera/').replace('Version/', 'Safari/').replace('/', ' ') ?? 'Another browser'
  return `${browser} on ${system}`
}

// Open to visitors too, because the sign-in page can break as well. Nobody is named in it.
router.post('/', errorLimiter, async (req, res) => {
  const message = asText(req.body.message)
  if (!message) return res.status(400).json({ error: 'An error needs a message.' })
  await recordError({
    source: 'browser', name: asText(req.body.name) || 'Error', message, stack: asText(req.body.stack),
    place: asText(req.body.place), version: asText(req.body.version), browser: browserName(req.get('user-agent')),
  })
  res.status(202).json({ recorded: true })
})

export default router
