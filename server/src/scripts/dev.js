// npm run dev: starts the local database when server/.env has no MONGODB_URI,
// then the server, which restarts by itself whenever you save a file.
import dotenv from 'dotenv'
import { spawn } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { hidePassword } from '../config/database.js'
import { findDatabase } from '../config/localMongo.js'

const serverFolder = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
dotenv.config({ path: resolve(serverFolder, '.env'), quiet: true })

let database
try { database = await findDatabase() } catch (error) {
  console.error(`[NovaChat] The local database did not start: ${hidePassword(error.message)}`)
  process.exit(1)
}

const server = spawn(process.execPath, ['--watch', 'src/server.js'], {
  cwd: serverFolder, stdio: 'inherit', env: { ...process.env, MONGODB_URI: database.uri },
})
server.once('exit', async code => {
  await database.stop()
  process.exit(code ?? 0)
})
// Ctrl+C reaches the server too. Wait for it to stop, then stop the database.
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.kill(signal))
