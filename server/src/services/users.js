import { randomBytes, randomUUID } from 'node:crypto'
import bcrypt from 'bcryptjs'
import { isDuplicate } from '../config/database.js'
import { User } from '../models/User.js'

const initialsOf = name => name.split(/\s+/).map(part => [...part][0]).slice(0, 2).join('').toUpperCase()

/** What other people may see. */
export const PUBLIC_FIELDS = 'name username avatar bio'
export const publicUser = ({ _id, name, username, avatar, bio }) => ({ id: _id, name, username, avatar, bio })

/** What is needed to decide whether a token is still good. */
export async function findSession(id) {
  const user = await User.findById(id, 'role suspendedAt tokenVersion').lean()
  return user && { id: user._id, role: user.role, suspendedAt: user.suspendedAt, tokenVersion: user.tokenVersion }
}

export async function findPublicProfile(id) {
  const user = await User.findById(id, PUBLIC_FIELDS).lean()
  return user && publicUser(user)
}

/** The account as its owner sees it. Never includes the password hash. */
export async function findOwnProfile(id) {
  const user = await User.findById(id, `${PUBLIC_FIELDS} email role createdAt location`).lean()
  return user && { ...publicUser(user), email: user.email, role: user.role, createdAt: user.createdAt, sharesLocation: Boolean(user.location) }
}

/** One decimal is about 11 km. The app rounds too, but an exact place must not get in by mistake. */
const roundPlace = value => Math.round(value * 10) / 10

export async function setLocation(id, place) {
  await User.updateOne({ _id: id }, { location: place && { latitude: roundPlace(place.latitude), longitude: roundPlace(place.longitude), updatedAt: new Date() } })
}

export async function findCredentials(field, value) {
  if (!['_id', 'email'].includes(field)) throw new Error('Unsupported field')
  const user = await User.findOne({ [field]: value }, 'passwordHash suspendedAt').lean()
  return user && { id: user._id, passwordHash: user.passwordHash, suspendedAt: user.suspendedAt }
}

/** 'email', 'username', or '' when both are free. */
export async function findTaken(email, username) {
  const user = await User.findOne({ $or: [{ email }, { username }] }, 'email').lean()
  return !user ? '' : user.email === email ? 'email' : 'username'
}

/** Returns the new id, or null when the email or username is taken. */
export async function createUser({ name, username, email, passwordHash }) {
  try {
    const user = await User.create({ _id: randomUUID(), name, username, email, passwordHash, avatar: initialsOf(name) })
    return user._id
  } catch (error) {
    if (isDuplicate(error)) return null
    throw error
  }
}

/** Returns false when the username is taken. */
export async function updateProfile(id, { name, username, bio }) {
  try {
    await User.updateOne({ _id: id }, { name, username, bio, avatar: initialsOf(name) })
    return true
  } catch (error) {
    if (isDuplicate(error)) return false
    throw error
  }
}

/** Also ends every existing session, by raising the token version. */
export async function changePassword(id, passwordHash) {
  await User.updateOne({ _id: id }, { $set: { passwordHash }, $inc: { tokenVersion: 1 } })
}

/** Signs an account out everywhere. The password stays the same. */
export async function endSessions(id) {
  await User.updateOne({ _id: id }, { $inc: { tokenVersion: 1 } })
}

/** For someone who forgot their password. Returns the new one, which is stored nowhere in readable form. */
export async function setTemporaryPassword(id) {
  const temporary = randomBytes(9).toString('base64url')
  await changePassword(id, await bcrypt.hash(temporary, 12))
  return temporary
}

/** Matches text anywhere in a field, ignoring case. Special characters are escaped, so they are plain text. */
export const contains = text => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')

export async function searchUsers(query, exceptId) {
  const match = contains(query)
  const users = await User.find({ _id: { $ne: exceptId }, suspendedAt: null, $or: [{ username: match }, { name: match }] }, 'name username avatar')
    .sort({ username: 1 }).limit(20).lean()
  return users.map(({ _id, name, username, avatar }) => ({ id: _id, name, username, avatar }))
}
