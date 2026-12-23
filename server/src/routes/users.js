import { Router } from 'express'
import { authenticate } from '../middleware/auth.js'
import { announceProfile } from '../services/profileUpdates.js'
import { findOwnProfile, searchUsers, setLocation, updateProfile } from '../services/users.js'
import { asText, bioError, nameError, usernameError } from '../utils/validation.js'

const router = Router()
router.use(authenticate)

// Online status is not part of a search result. Only an accepted chat shows it.
router.get('/search', async (req, res) => {
  const query = asText(req.query.q)
  res.json({ users: query.length < 2 || query.length > 60 ? [] : await searchUsers(query, req.userId) })
})

// "me" always means the signed-in user from the token. No route here accepts
// another person's id, so nobody can edit someone else's profile.
router.patch('/me', async (req, res) => {
  const name = asText(req.body.name)
  const username = asText(req.body.username).toLowerCase()
  const bio = asText(req.body.bio)
  const error = nameError(name) || usernameError(username) || bioError(bio)
  if (error) return res.status(400).json({ error })
  if (!(await updateProfile(req.userId, { name, username, bio }))) return res.status(409).json({ error: 'That username is already taken.' })
  await announceProfile(req.app.get('io'), req.userId)
  res.json({ user: await findOwnProfile(req.userId) })
})

// Sharing a location is always a choice. The app asks, rounds it, and can remove it at any time.
router.put('/me/location', async (req, res) => {
  const { latitude, longitude } = req.body
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return res.status(400).json({ error: 'That is not a location.' })
  await setLocation(req.userId, { latitude, longitude })
  res.json({ user: await findOwnProfile(req.userId) })
})

router.delete('/me/location', async (req, res) => {
  await setLocation(req.userId, null)
  res.json({ user: await findOwnProfile(req.userId) })
})

export default router
