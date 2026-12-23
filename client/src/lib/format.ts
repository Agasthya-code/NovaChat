export const formatTime = (value?: string | null) =>
  value ? new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit' }).format(new Date(value)) : ''

export const formatDate = (value: string) => new Intl.DateTimeFormat('en', { dateStyle: 'medium' }).format(new Date(value))

export const formatDateTime = (value: string) => new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))

export function formatDuration(seconds: number) {
  const minutes = Math.round(seconds / 60)
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60).toLocaleString('en')} h ${minutes % 60} min`
}

export const formatSize = (bytes: number) => bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`

export const initials = (name: string) =>
  name.trim().split(/\s+/).map(part => part[0]).join('').slice(0, 2).toUpperCase()

const avatarColors = ['rose', 'blue', 'amber', 'mint', 'violet']

/** Picks a colour from the user's id, so the same person always gets the same one. */
export const colorFor = (id: string) =>
  avatarColors[Array.from(id).reduce((sum, char) => sum + char.charCodeAt(0), 0) % avatarColors.length]
