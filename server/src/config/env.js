// server.js loads server/.env before it imports this file.
const PLACEHOLDER_SECRETS = new Set(['dev-only-change-me', 'replace-with-a-long-random-secret'])

function readJwtSecret() {
  const secret = process.env.JWT_SECRET?.trim() ?? ''
  if (!secret || PLACEHOLDER_SECRETS.has(secret)) {
    console.error([
      `[NovaChat] Not starting: JWT_SECRET is ${secret ? 'still the example value' : 'missing'}.`,
      'Anyone who knows the secret can sign in as any user, so it must be random and private.',
      'Create one with this command, then set it as JWT_SECRET in server/.env:',
      '  node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'hex\'))"',
    ].join('\n'))
    process.exit(1)
  }
  if (secret.length < 32) console.warn('[NovaChat] Warning: JWT_SECRET is shorter than 32 characters. Use a longer random value before you deploy.')
  return secret
}

export const jwtSecret = readJwtSecret()

function readMongoUri() {
  const uri = process.env.MONGODB_URI?.trim()
  if (!uri) {
    console.error([
      '[NovaChat] Not starting: MONGODB_URI is missing.',
      'On your own computer, use "npm run dev". It starts a local database for you.',
      'On a hosting service, set MONGODB_URI to your MongoDB Atlas address.',
    ].join('\n'))
    process.exit(1)
  }
  return uri
}

export const mongoUri = readMongoUri()
