// A private MongoDB for development, so nobody needs an account to run NovaChat.
// Its data is kept in server/data/mongo. The first start downloads MongoDB itself.
import { mkdirSync } from 'node:fs'
import { connect } from 'node:net'
import { dirname, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import mongoose from 'mongoose'

const PORT = 27018 // not 27017, so it never clashes with a MongoDB you installed yourself
// journal=true: a write counts as done only once it is on the disk, so closing the
// window or a crash cannot lose it. Atlas does this by itself.
const uri = `mongodb://127.0.0.1:${PORT}/novachat?journal=true`
const dataFolder = resolve(dirname(fileURLToPath(import.meta.url)), '../../data/mongo')
// Atlas Free runs MongoDB 8.0, so the same version is used here.
export const MONGO_VERSION = '8.0.40'

const isRunning = () => new Promise(done => {
  const socket = connect(PORT, '127.0.0.1')
  socket.once('connect', () => { socket.destroy(); done(true) })
  socket.once('error', () => done(false))
})

/** Asks MongoDB to finish its work and close. On Windows the library would end it by force. */
async function shutDown() {
  const client = new mongoose.mongo.MongoClient(uri, { serverSelectionTimeoutMS: 3000 })
  try { await client.db('admin').command({ shutdown: 1 }) } catch { /* MongoDB closes the connection instead of answering */ }
  await client.close()
  for (let attempt = 0; attempt < 50 && await isRunning(); attempt++) await delay(200)
}

/** Starts the local database, or uses the one that already runs. */
export async function openLocalMongo() {
  if (await isRunning()) return { uri, stop: async () => {} }
  const { MongoMemoryServer } = await import('mongodb-memory-server-core')
  mkdirSync(dataFolder, { recursive: true })
  console.log('[NovaChat] Starting the local database. The first time, this downloads MongoDB and can take several minutes.')
  const server = await MongoMemoryServer.create({
    binary: { version: MONGO_VERSION },
    instance: { port: PORT, dbPath: dataFolder, storageEngine: 'wiredTiger', launchTimeout: 60_000 },
  })
  const stop = async () => {
    await shutDown()
    await server.stop({ doCleanup: false }) // doCleanup would delete the data
  }
  return { uri, stop }
}

/** The database for scripts: the one in server/.env, otherwise the local one. */
export async function findDatabase() {
  if (process.env.MONGODB_URI) return { uri: process.env.MONGODB_URI, stop: async () => {} }
  return openLocalMongo()
}
