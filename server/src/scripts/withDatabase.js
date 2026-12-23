import dotenv from 'dotenv'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { closeDatabase, connectDatabase, explainConnectionError } from '../config/database.js'
import { findDatabase } from '../config/localMongo.js'

/** Opens the database, runs one job, and closes it again. The job returns the exit code. */
export async function withDatabase(job) {
  dotenv.config({ path: resolve(dirname(fileURLToPath(import.meta.url)), '../../.env'), quiet: true })
  const database = await findDatabase()
  try {
    await connectDatabase(database.uri)
  } catch (error) {
    console.error(explainConnectionError(error))
    await database.stop()
    process.exit(1)
  }
  let code = 1
  try { code = (await job()) ?? 0 } catch (error) { console.error('[NovaChat]', error) }
  await closeDatabase()
  await database.stop()
  process.exit(code)
}
