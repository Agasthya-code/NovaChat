export const formatTime = (value?: string | null) =>
  value ? new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit' }).format(new Date(value)) : ''

export const formatDate = (value: string) => new Intl.DateTimeFormat('en', { dateStyle: 'medium' }).format(new Date(value))

export const initials = (name: string) =>
  name.trim().split(/\s+/).map(part => part[0]).join('').slice(0, 2).toUpperCase()

const avatarColors = ['rose', 'blue', 'amber', 'mint', 'violet']

/** Picks a colour from the user's id, so the same person always gets the same one. */
export const colorFor = (id: string) =>
  avatarColors[Array.from(id).reduce((sum, char) => sum + char.charCodeAt(0), 0) % avatarColors.length]
