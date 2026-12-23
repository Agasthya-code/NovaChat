import { hasNullCharacter } from './text.js'

export const asText = value => typeof value === 'string' ? value.trim() : ''
/** Spaces are allowed in a password, so they are not removed. */
export const asPassword = value => typeof value === 'string' ? value : ''

/** Each check returns an error message, or '' when the value is fine. */
export function nameError(name) {
  return name.length < 2 || name.length > 60 || hasNullCharacter(name) ? 'Name must be between 2 and 60 characters.' : ''
}

export function usernameError(username) {
  return /^[a-z0-9_]{3,24}$/.test(username) ? '' : 'Username must be 3–24 characters using letters, numbers, or underscores.'
}

export function emailError(email) {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && !hasNullCharacter(email) ? '' : 'Enter a valid email address.'
}

export function bioError(bio) {
  return bio.length > 200 || hasNullCharacter(bio) ? 'Bio must be at most 200 characters.' : ''
}

export function passwordError(password) {
  if (password.length < 8) return 'Password must be at least 8 characters.'
  // bcrypt ignores everything after 72 bytes. An emoji or accented letter uses more than one byte.
  if (Buffer.byteLength(password) > 72) return 'Password is too long. Use at most 72 characters, or fewer with emoji or accented letters.'
  return hasNullCharacter(password) ? 'The password contains a character that is not allowed.' : ''
}
