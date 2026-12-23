import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { readFileSync, unlinkSync } from 'node:fs'
import { createServer as createNetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import Database from 'better-sqlite3'
import { MongoMemoryServer } from 'mongodb-memory-server-core'
import mongoose from 'mongoose'
import { io as createSocket } from 'socket.io-client'
import { MONGO_VERSION } from './config/localMongo.js'
import { Conversation } from './models/Conversation.js'
import { Message } from './models/Message.js'
import { User } from './models/User.js'

const here = dirname(fileURLToPath(import.meta.url))
const suffix = randomUUID().slice(0, 8)
const password = `T-${randomUUID()}-aA9!`
const oldDbPath = join(tmpdir(), `novachat-selftest-${suffix}-old.sqlite`)
const clients = []
const processes = []
let mongo

/** The built-in fetch, but a broken connection names the request it broke. */
async function fetch(url, options) {
  try { return await globalThis.fetch(url, options) } catch (error) {
    throw new Error(`${options?.method ?? 'GET'} ${url} got no answer:`, { cause: error.cause ?? error })
  }
}

async function freePort() {
  const listener = createNetServer()
  await new Promise((resolveListen, reject) => listener.once('error', reject).listen(0, '127.0.0.1', resolveListen))
  const port = listener.address().port
  await new Promise(resolveClose => listener.close(resolveClose))
  return port
}

async function waitForHttp(url, process, label) {
  for (let attempt = 0; attempt < 80; attempt++) {
    if (process.exitCode !== null) throw new Error(`${label} exited with code ${process.exitCode}`)
    try { const response = await fetch(url); if (response.ok) return response } catch { /* process is still starting */ }
    await delay(200)
  }
  throw new Error(`${label} did not become ready at ${url}`)
}

async function request(baseUrl, path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, { ...options, headers: { 'content-type': 'application/json', ...(options.token ? { authorization: `Bearer ${options.token}` } : {}), ...options.headers } })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(`${path} returned ${response.status}: ${body.error ?? 'unknown error'}`)
  return body
}

function connect(baseUrl, token) {
  return new Promise((resolveConnect, reject) => {
    const socket = createSocket(baseUrl, { auth: { token }, reconnection: false, timeout: 5000 })
    clients.push(socket)
    socket.once('connect', () => resolveConnect(socket))
    socket.once('connect_error', reject)
  })
}

function waitFor(socket, event, predicate = () => true) {
  return new Promise((resolveEvent, reject) => {
    const timeout = setTimeout(() => { socket.off(event, listener); reject(new Error(`Timed out waiting for ${event}`)) }, 5000)
    const listener = value => { if (predicate(value)) { clearTimeout(timeout); socket.off(event, listener); resolveEvent(value) } }
    socket.on(event, listener)
  })
}

function check(condition, message) {
  if (!condition) throw new Error(message)
}

/** Sends a request exactly as given and returns the status, so error answers can be checked. */
async function rawRequest(baseUrl, path, { token, headers, ...options } = {}) {
  const response = await fetch(`${baseUrl}${path}`, { ...options, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers } })
  return { status: response.status, headers: response.headers, body: await response.json().catch(() => ({})) }
}

const emitWithReply = (socket, event, payload) => socket.timeout(5000).emitWithAck(event, payload)

/** Records matching events for a moment, to prove that something is NOT sent. */
async function collect(socket, event, milliseconds) {
  const events = []
  const listener = value => events.push(value)
  socket.on(event, listener)
  await delay(milliseconds)
  socket.off(event, listener)
  return events
}

/** Sends a message the way the app does: with an id made on the sender's device. */
const sendMessage = (socket, conversationId, content, id = randomUUID()) => emitWithReply(socket, 'message:send', { id, conversationId, content })
const confirmReceived = (socket, ...ids) => emitWithReply(socket, 'message:received', { ids })

async function runServerOnce(env) {
  const child = spawn(process.execPath, ['src/server.js'], { cwd: resolve(here, '..'), stdio: 'ignore', env: { ...process.env, MONGODB_URI: mongo.getUri('selftest'), HOST: '127.0.0.1', ...env } })
  processes.push(child)
  return Promise.race([new Promise(done => child.once('exit', done)), delay(8000).then(() => 'still running')])
}

try {
  mongo = await MongoMemoryServer.create({ binary: { version: MONGO_VERSION }, instance: { launchTimeout: 60_000 } })
  await mongoose.connect(mongo.getUri('selftest'))

  for (const JWT_SECRET of ['', 'dev-only-change-me', 'replace-with-a-long-random-secret']) {
    const exitCode = await runServerOnce({ JWT_SECRET, PORT: String(await freePort()) })
    check(exitCode === 1, `The server must refuse to start with JWT_SECRET "${JWT_SECRET}", got ${exitCode}`)
  }
  check(await runServerOnce({ JWT_SECRET: randomUUID(), MONGODB_URI: '', PORT: String(await freePort()) }) === 1, 'The server must refuse to start without MONGODB_URI')

  const backendPort = await freePort()
  const frontendPort = await freePort()
  const backendUrl = `http://127.0.0.1:${backendPort}`
  const clientUrl = `http://127.0.0.1:${frontendPort}`
  const serverProcess = spawn(process.execPath, ['src/server.js'], { cwd: resolve(here, '..'), stdio: 'inherit', env: { ...process.env, PORT: String(backendPort), HOST: '127.0.0.1', MONGODB_URI: mongo.getUri('selftest'), JWT_SECRET: randomUUID() } })
  processes.push(serverProcess)
  const healthResponse = await waitForHttp(`${backendUrl}/api/health`, serverProcess, 'API server')
  const health = await healthResponse.json()
  if (health.status !== 'ok' || health.service !== 'novachat-api') throw new Error(`Unexpected health response: ${JSON.stringify(health)}`)

  const viteCli = resolve(here, '../../client/node_modules/vite/bin/vite.js')
  const viteProcess = spawn(process.execPath, [viteCli, '--host', '127.0.0.1', '--port', String(frontendPort), '--strictPort'], { cwd: resolve(here, '../../client'), stdio: 'inherit', env: { ...process.env, VITE_API_URL: '/api', VITE_API_PROXY_TARGET: backendUrl, VITE_SOCKET_URL: '' } })
  processes.push(viteProcess)
  await waitForHttp(clientUrl, viteProcess, 'Vite server')
  const proxiedHealth = await request(clientUrl, '/api/health')
  if (proxiedHealth.service !== 'novachat-api') throw new Error('Vite API proxy did not reach the NovaChat backend')
  const corsResponse = await fetch(`${backendUrl}/api/health`, { headers: { origin: clientUrl } })
  if (corsResponse.headers.get('access-control-allow-origin') !== clientUrl) throw new Error('Backend CORS did not allow the local Vite origin')

  const a = await request(clientUrl, '/api/auth/register', { method: 'POST', body: JSON.stringify({ name: 'Test User A', username: `usera_${suffix}`, email: `usera-${suffix}@test.invalid`, password }) })
  const b = await request(clientUrl, '/api/auth/register', { method: 'POST', body: JSON.stringify({ name: 'Test User B', username: `userb_${suffix}`, email: `userb-${suffix}@test.invalid`, password }) })
  if (a.user.password_hash || a.user.passwordHash) throw new Error('Registration response exposed a password hash')
  const { passwordHash: storedHash } = await User.findById(a.user.id).lean()
  if (!storedHash?.startsWith('$2') || storedHash === password) throw new Error('The password was not stored as a bcrypt hash')

  const duplicate = await fetch(`${clientUrl}/api/auth/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Duplicate User', username: `other_${suffix}`, email: `usera-${suffix}@test.invalid`, password }) })
  if (duplicate.status !== 409) throw new Error(`Duplicate email should return 409, got ${duplicate.status}`)
  const login = await request(clientUrl, '/api/auth/login', { method: 'POST', body: JSON.stringify({ email: `usera-${suffix}@test.invalid`, password }) })
  if (login.user.id !== a.user.id || !login.token) throw new Error('Login did not return the registered account and an authenticated token')

  const search = await request(clientUrl, `/api/users/search?q=userb_${suffix}`, { token: a.token })
  if (!search.users.some(person => person.id === b.user.id) || search.users.some(person => person.id === a.user.id)) throw new Error('Account search did not return only the other account')

  // Chat requests: nothing can be written before the other person accepts.
  const c = await request(clientUrl, '/api/auth/register', { method: 'POST', body: JSON.stringify({ name: 'Test User C', username: `userc_${suffix}`, email: `userc-${suffix}@test.invalid`, password }) })
  const askChat = (token, userId) => rawRequest(backendUrl, '/api/conversations', { method: 'POST', token, body: JSON.stringify({ userId }) })
  const acceptChat = (token, id) => rawRequest(backendUrl, `/api/conversations/${id}/accept`, { method: 'POST', token })
  const closeChat = (token, id) => rawRequest(backendUrl, `/api/conversations/${id}`, { method: 'DELETE', token })
  const chatWith = async (token, userId) => (await request(backendUrl, '/api/conversations', { token })).conversations.find(item => item.user.id === userId)
  const socketA = await connect(clientUrl, a.token)
  const socketB = await connect(clientUrl, b.token)
  const socketC = await connect(clientUrl, c.token)
  const requestAtB = waitFor(socketB, 'conversations:changed')
  const asked = await askChat(a.token, b.user.id)
  check(asked.status === 201 && asked.body.status === 'pending', 'The chat request was not sent')
  await requestAtB
  const requestSeenByB = await chatWith(b.token, a.user.id)
  const conversationId = requestSeenByB.id
  check(requestSeenByB.status === 'pending' && !requestSeenByB.requestedByMe && !('online' in requestSeenByB.user) && !('bio' in requestSeenByB.user), 'The request looked wrong, or showed more than a name')
  check((await sendMessage(socketA, conversationId, 'too early')).error && (await sendMessage(socketB, conversationId, 'too early')).error, 'A message went through before the request was accepted')
  check((await acceptChat(a.token, conversationId)).status === 404 && (await acceptChat(c.token, conversationId)).status === 404, 'Someone else than the receiver could accept the request')
  check((await closeChat(c.token, conversationId)).status === 404, 'A stranger could close the request')
  check((await askChat(a.token, b.user.id)).body.status === 'pending' && await Conversation.countDocuments() === 1, 'Asking twice made a second request')
  const acceptedAtA = waitFor(socketA, 'conversations:changed')
  check((await acceptChat(b.token, conversationId)).status === 200, 'The request could not be accepted')
  await acceptedAtA
  check((await chatWith(a.token, b.user.id)).user.online === true, 'An accepted chat does not show online status')

  // A message stays on the server only until the other device has saved it.
  const receivedByA = waitFor(socketA, 'message:new', message => message.senderId === a.user.id)
  const receivedByB = waitFor(socketB, 'message:new', message => message.senderId === a.user.id)
  const firstId = randomUUID()
  check((await emitWithReply(socketA, 'message:send', { id: firstId, conversationId, content: 'Hello from account A', senderId: b.user.id })).message, 'The message was not accepted')
  check((await receivedByA).id === firstId && (await receivedByB).id === firstId, 'The two sockets received different message IDs')
  check((await sendMessage(socketA, conversationId, 'Hello from account A', firstId)).message?.id === firstId && await Message.countDocuments() === 1, 'Sending the same message again made a second one')
  check((await sendMessage(socketB, conversationId, 'not mine', firstId)).error, 'An id that belongs to another message was accepted')
  await confirmReceived(socketC, firstId)
  await confirmReceived(socketA, firstId)
  check(await Message.countDocuments() === 1, 'Someone else than the receiver could delete a waiting message')
  const deliveredAtA = waitFor(socketA, 'message:status', status => status.conversationId === conversationId && status.deliveredUpTo)
  await confirmReceived(socketB, firstId)
  check((await deliveredAtA).userId === b.user.id && await Message.countDocuments() === 0, 'A delivered message stayed on the server')
  const readAtA = waitFor(socketA, 'message:status', status => status.conversationId === conversationId && status.readUpTo)
  socketB.emit('message:read', { conversationId, upTo: (await receivedByB).createdAt })
  check((await readAtA).readUpTo === (await receivedByB).createdAt, 'The read time is wrong')
  check((await chatWith(a.token, b.user.id)).peerReadUpTo === (await receivedByB).createdAt, 'The read time was not kept for later')
  const replyAtA = waitFor(socketA, 'message:new', message => message.senderId === b.user.id)
  await sendMessage(socketB, conversationId, 'Hello back from account B')
  await confirmReceived(socketA, (await replyAtA).id)

  // Bad input gets a 400, never a 500.
  for (const [label, path, options] of [
    ['broken JSON', '/api/auth/login', { method: 'POST', body: '{"email":' }],
    ['no body on login', '/api/auth/login', { method: 'POST' }],
    ['no body on register', '/api/auth/register', { method: 'POST' }],
    ['a list instead of an object', '/api/auth/register', { method: 'POST', body: '[]' }],
    ['no body on new conversation', '/api/conversations', { method: 'POST', token: a.token }],
    ['a null character in the email', '/api/auth/register', { method: 'POST', body: JSON.stringify({ name: 'Null', username: `null_${suffix}`, email: `a\u0000${suffix}@test.invalid`, password }) }],
    ['a password over 72 bytes', '/api/auth/register', { method: 'POST', body: JSON.stringify({ name: 'Long', username: `long_${suffix}`, email: `long-${suffix}@test.invalid`, password: '😀'.repeat(19) }) }],
    ['an object instead of an email', '/api/auth/login', { method: 'POST', body: '{"email":{"$gt":""},"password":{"$gt":""}}' }],
    ['an object instead of a user id', '/api/conversations', { method: 'POST', token: a.token, body: '{"userId":{"$ne":""}}' }],
  ]) {
    const { status } = await rawRequest(backendUrl, path, options)
    check(status === 400, `Expected 400 for ${label}, got ${status}`)
  }
  const { headers } = await rawRequest(backendUrl, '/api/health')
  check(headers.get('x-content-type-options') === 'nosniff' && !headers.has('x-powered-by'), 'Security headers are missing')

  // Messages that used to stop the whole server.
  for (const payload of [undefined, null, 'text', 42, [], { conversationId, content: 'no id' }, { id: randomUUID(), conversationId, content: { a: 1 } }, { id: randomUUID(), conversationId, content: '\u0000abc' }, { id: randomUUID(), conversationId: { $ne: '' }, content: 'abc' }]) {
    const answer = await emitWithReply(socketA, 'message:send', payload)
    check(answer.error, `A malformed message was accepted: ${JSON.stringify(payload)}`)
  }
  const oddReply = waitFor(socketB, 'message:new', message => message.content === 'reply is not a function')
  socketA.emit('message:send', { id: randomUUID(), conversationId, content: 'reply is not a function' }, 'not a function')
  await confirmReceived(socketB, (await oddReply).id)
  for (const event of ['message:read', 'message:received', 'typing:set']) socketA.emit(event, null, 'not a function')
  check((await rawRequest(backendUrl, '/api/health')).status === 200 && serverProcess.exitCode === null, 'The server did not survive malformed messages')

  // A third user cannot write in the chat and learns nothing about who is online.
  check((await sendMessage(socketC, conversationId, 'let me in')).error, 'A stranger could send into the chat')
  const [found] = (await request(clientUrl, `/api/users/search?q=userb_${suffix}`, { token: c.token })).users
  check(found.id === b.user.id && !('online' in found) && !('email' in found) && !('bio' in found), 'Search showed more than a name')

  // Going offline and online again: only the chat partner hears about it, and waiting messages arrive then.
  const seenByC = collect(socketC, 'presence:update', 2500)
  const offlineAtA = waitFor(socketA, 'presence:update', event => event.userId === b.user.id && !event.online)
  socketB.disconnect()
  await offlineAtA
  const waiting = await sendMessage(socketA, conversationId, 'Are you there?')
  const lastTick = (await chatWith(a.token, b.user.id)).peerDeliveredUpTo
  check(lastTick < waiting.message.createdAt, 'A message to an offline user counted as delivered')
  const onlineAtA = waitFor(socketA, 'presence:update', event => event.userId === b.user.id && event.online)
  const lateTickAtA = waitFor(socketA, 'message:status', event => event.deliveredUpTo === waiting.message.createdAt)
  const socketB2 = await connect(clientUrl, b.token)
  await onlineAtA
  const inbox = token => request(backendUrl, '/api/messages/waiting', { token })
  check((await inbox(b.token)).messages.map(message => message.id).join() === waiting.message.id && (await inbox(c.token)).messages.length === 0, 'The waiting message did not reach exactly the right person')
  await confirmReceived(socketB2, waiting.message.id)
  await lateTickAtA
  check((await inbox(b.token)).messages.length === 0 && await Message.countDocuments() === 0, 'A message was still waiting after it was saved')
  check(!(await seenByC).some(event => event.userId !== c.user.id), 'A stranger received online updates')

  // Many waiting messages arrive in pages, in order, and there is a limit to how many can wait.
  const sameMoment = new Date()
  await Message.insertMany(Array.from({ length: 500 }, (_, index) => ({ _id: randomUUID(), conversationId, senderId: a.user.id, content: `old ${index}`, createdAt: sameMoment, waitingFor: [b.user.id] })))
  check((await sendMessage(socketA, conversationId, 'one too many')).error?.includes('waiting'), 'The limit for waiting messages did not work')
  const collected = new Set()
  for (let hasMore = true, pages = 0; hasMore; pages++) {
    check(pages < 10, 'Paging never ended')
    const page = await inbox(b.token)
    page.messages.forEach(message => collected.add(message.id))
    await confirmReceived(socketB2, ...page.messages.map(message => message.id))
    hasMore = page.hasMore
  }
  check(collected.size === 500 && await Message.countDocuments() === 0, `Only ${collected.size} of 500 waiting messages arrived`)
  const expiry = (await Message.collection.indexes()).find(index => index.expireAfterSeconds === 0)
  check(expiry?.key.expiresAt === 1, 'Messages that nobody collects would never be deleted')

  // Speed limits.
  // When both people ask, the second request accepts the first.
  check((await askChat(c.token, a.user.id)).body.status === 'pending' && (await askChat(a.token, c.user.id)).body.status === 'accepted', 'Two crossing requests did not open the chat')
  const chatWithC = (await chatWith(c.token, a.user.id)).id
  const burst = await Promise.all(Array.from({ length: 15 }, (_, index) => sendMessage(socketC, chatWithC, `burst ${index}`)))
  const accepted = burst.filter(answer => answer.message).map(answer => answer.message)
  // C's refused message above counts too, unless 10 seconds have passed since.
  check([9, 10].includes(accepted.length) && burst.at(-1).error?.includes('too quickly'), `The message limit let ${accepted.length} of 15 through`)
  check(accepted.every((message, index) => index === 0 || message.createdAt > accepted[index - 1].createdAt), 'Fast messages were saved out of order')
  const wrongLogin = headers => rawRequest(backendUrl, '/api/auth/login', { method: 'POST', headers, body: JSON.stringify({ email: `userc-${suffix}@test.invalid`, password: 'wrong-password' }) })
  for (let attempt = 1; attempt <= 10; attempt++) check((await wrongLogin()).status === 401, `Wrong login ${attempt} should return 401`)
  check((await wrongLogin()).status === 429, 'The 11th wrong login was not limited')
  check((await wrongLogin({ 'cf-connecting-ip': '203.0.113.9', 'x-forwarded-for': '203.0.113.9' })).status === 429, 'A made-up address header got around the login limit')
  check((await rawRequest(backendUrl, '/api/auth/login', { method: 'POST', body: JSON.stringify({ email: `usera-${suffix}@test.invalid`, password }) })).status === 200, 'The login limit blocked a different account')

  // A bad session is reported with a code, so the client can tell it from a network error.
  const sessionError = await connect(clientUrl, 'bad-token').then(() => null, error => error)
  check(sessionError?.data?.code === 'INVALID_SESSION', 'A bad token was not reported as an invalid session')

  // Profile: only your own, validated, and chat partners see the change live.
  const patchMe = (token, body) => rawRequest(backendUrl, '/api/users/me', { method: 'PATCH', token, body: JSON.stringify(body) })
  const profileSeenByA = waitFor(socketA, 'user:updated', person => person.id === b.user.id)
  const edited = await patchMe(b.token, { name: 'Ben Edited', username: `userb2_${suffix}`, bio: 'Hello there', role: 'admin', id: a.user.id })
  check(edited.status === 200 && edited.body.user.id === b.user.id && edited.body.user.bio === 'Hello there' && edited.body.user.avatar === 'BE', 'The profile was not saved')
  check(edited.body.user.role === 'user', 'A user made themselves an administrator through the profile')
  const update = await profileSeenByA
  check(update.name === 'Ben Edited' && !('email' in update) && !('role' in update), 'The live profile update was wrong or showed private fields')
  check((await patchMe(b.token, { name: 'Ben', username: `usera_${suffix}`, bio: '' })).status === 409, 'A taken username was accepted')
  for (const body of [{}, { name: 'B', username: 'okay', bio: '' }, { name: 'Ben', username: 'not ok!', bio: '' }, { name: 'Ben', username: 'okay', bio: 'x'.repeat(201) }]) {
    check((await patchMe(b.token, body)).status === 400, `A bad profile was accepted: ${JSON.stringify(body)}`)
  }

  // Declining and ending. Afterwards only the person who said no can ask again.
  await askChat(b.token, c.user.id)
  const declined = (await chatWith(c.token, b.user.id)).id
  check((await closeChat(b.token, declined)).status === 200 && (await askChat(b.token, c.user.id)).body.status === 'pending', 'A request that was taken back could not be sent again')
  check((await closeChat(c.token, declined)).status === 200 && (await askChat(b.token, c.user.id)).status === 403, 'A declined request could be sent again')
  check((await askChat(c.token, b.user.id)).body.status === 'pending' && (await acceptChat(b.token, declined)).status === 200, 'The person who declined could not change their mind')
  const lastWord = await sendMessage(socketB2, declined, 'last word')
  check(lastWord.message && (await closeChat(c.token, declined)).status === 200, 'A chat could not be ended')
  check((await sendMessage(socketB2, declined, 'hello?')).error && !(await Message.exists({ conversationId: declined })), 'An ended chat still took or kept messages')
  check(!('online' in (await chatWith(b.token, c.user.id)).user), 'An ended chat still showed online status')

  // Reports.
  const report = (token, body) => rawRequest(backendUrl, '/api/reports', { method: 'POST', token, body: JSON.stringify(body) })
  // C sent A a burst of messages. A attaches two real ones, and one with a changed word.
  const attach = ({ id, conversationId: chatId, senderId, content, createdAt, proof }) => ({ id, conversationId: chatId, senderId, content, createdAt, proof })
  const attached = [attach(accepted[1]), attach(accepted[0]), { ...attach(accepted[2]), content: 'I never wrote this' }]
  const aboutC = { kind: 'user', userId: c.user.id, reason: 'spam', details: 'Sends too much', messages: attached }
  check((await report(a.token, aboutC)).status === 201 && (await report(a.token, aboutC)).status === 409, 'Reporting a user failed, or a repeat was accepted')
  check((await report(b.token, { kind: 'bug', details: 'The button does nothing' })).status === 201, 'Reporting a bug failed')
  for (const body of [{}, { kind: 'bug', details: 'short' }, { ...aboutC, reason: 'none' }, { ...aboutC, userId: a.user.id }, { ...aboutC, messages: 'all' }, { ...aboutC, messages: [null] }, { ...aboutC, messages: Array(51).fill(attached[0]) }, { ...aboutC, messages: [{ ...attached[0], senderId: b.user.id }] }, { ...aboutC, messages: [{ ...attached[0], content: { $ne: '' } }] }]) check((await report(a.token, body)).status === 400, `A bad report was accepted: ${JSON.stringify(body)}`)
  const mine = await request(backendUrl, '/api/reports/mine', { token: a.token })
  check(mine.reports.length === 1 && mine.reports[0].status === 'open', 'My reports did not list exactly my own report')

  // Owner rules. Registration cannot create an owner, the script can, and there is only ever one.
  const register = (name, extra = {}) => rawRequest(backendUrl, '/api/auth/register', { method: 'POST', body: JSON.stringify({ name: `Test ${name}`, username: `${name}_${suffix}`, email: `${name}-${suffix}@test.invalid`, password, ...extra }) })
  const boss = (await register('boss', { role: 'owner' })).body
  check(boss.user.role === 'user', 'Registration created an owner')
  const runNode = (...args) => new Promise(done => spawn(process.execPath, args, { cwd: resolve(here, '..'), stdio: 'ignore', env: { ...process.env, MONGODB_URI: mongo.getUri('selftest') } }).once('exit', done))
  const makeOwner = username => runNode('src/scripts/makeOwner.js', username)
  // An "admin" from an older version has no power, and loses the old role when an owner is chosen.
  await User.collection.updateOne({ _id: c.user.id }, { $set: { role: 'admin' } })
  const asAdmin = (path, { token = boss.token, adminToken, body, ...options } = {}) => rawRequest(backendUrl, `/api/admin${path}`, { token, headers: adminToken ? { 'x-admin-token': adminToken } : {}, ...(body ? { body: JSON.stringify(body) } : {}), ...options })
  const adminRoutes = [
    ['GET', '/overview'], ['GET', '/users'], ['GET', `/users/${b.user.id}`], ['PATCH', `/users/${b.user.id}`], ['DELETE', `/users/${b.user.id}`],
    ...['suspend', 'restore', 'sign-out', 'temporary-password'].map(action => ['POST', `/users/${b.user.id}/${action}`]),
    ['GET', '/reports'], ['PATCH', '/reports/any'], ['GET', '/errors'], ['PATCH', '/errors/any'], ['PATCH', '/settings'], ['GET', '/activity'],
  ]
  // Counts the routes in the file, so a new one cannot be forgotten in the list above.
  const declared = readFileSync(resolve(here, 'routes/admin.js'), 'utf8').match(/^router\.(get|post|patch|put|delete)\(/gm).length
  check(declared === adminRoutes.length + 1, `The self-test knows ${adminRoutes.length + 1} admin routes, but there are ${declared}`)
  for (const [method, path] of [['POST', '/unlock'], ...adminRoutes]) {
    for (const [who, token, expected] of [['A normal user', a.token, 403], ['An old admin', c.token, 403], ['A signed-out visitor', '', 401]]) {
      const { status } = await asAdmin(path, { method, token, body: method === 'GET' ? undefined : { password } })
      check(status === expected, `${who} got ${status} from ${method} /api/admin${path}`)
    }
  }
  check(await makeOwner('nobody_here') === 1 && await makeOwner(`userb2_${suffix}`) === 0 && await makeOwner(`boss_${suffix}`) === 0, 'The owner script failed')
  check(await User.countDocuments({ role: 'owner' }) === 1 && await User.countDocuments({ role: 'user' }) === 3, 'Choosing a new owner left the old one, or an old admin, in place')
  check(await User.updateOne({ _id: a.user.id }, { role: 'owner' }).then(() => false, error => error.code === 11000), 'The database accepted a second owner')

  // The panel stays locked until the owner types the password. A session alone is not enough.
  for (const [method, path] of adminRoutes) check((await asAdmin(path, { method })).status === 423, `${method} /api/admin${path} worked while the panel was locked`)
  const unlock = secret => asAdmin('/unlock', { method: 'POST', body: { password: secret } })
  check((await unlock('wrong-password')).status === 400 && (await unlock({ $ne: '' })).status === 400, 'A wrong password unlocked the panel')
  const { adminToken } = (await unlock(password)).body
  check(adminToken, 'The right password did not unlock the panel')
  for (const wrong of [boss.token, 'nonsense', `${adminToken}x`]) check((await asAdmin('/overview', { adminToken: wrong })).status === 423, 'Something else than the admin token opened the panel')
  check((await asAdmin('/overview', { adminToken, token: a.token })).status === 403, 'A stolen admin token worked in another account')
  check((await asAdmin('/overview', { adminToken, token: adminToken })).status === 401, 'An admin token worked as a session')
  const admin = async (path, options = {}) => {
    const { status, body, headers } = await asAdmin(path, { adminToken, ...options })
    if (status !== 200) throw new Error(`/api/admin${path} returned ${status}: ${body.error}`)
    return { ...body, headers }
  }

  const overview = await admin('/overview')
  check(overview.stats.total === 4 && overview.stats.suspended === 0 && overview.stats.openReports === 2 && overview.stats.online === 3, `Wrong admin numbers: ${JSON.stringify(overview.stats)}`)
  check(overview.days.length === 14 && overview.days.reduce((sum, day) => sum + day.signUps, 0) === 4 && overview.days.reduce((sum, day) => sum + day.messages, 0) >= 10 && overview.server.databaseBytes > 0, `Wrong overview: ${JSON.stringify(overview)}`)
  check((await admin('/overview?days=30')).days.length === 30 && (await asAdmin('/overview?days=9999', { adminToken })).status === 400, 'The period of the overview is wrong')
  const lists = JSON.stringify([overview, await admin('/users'), await admin('/activity')])
  for (const secret of ['Hello from account A', 'burst 1', '"password', '@test.invalid', conversationId]) check(!lists.includes(secret), `An admin list contained private data: ${secret}`)
  const detail = (await admin(`/users/${a.user.id}`)).user
  check(detail.email === `usera-${suffix}@test.invalid` && detail.reportsSent === 1 && detail.online === true && !('passwordHash' in detail) && !('tokenVersion' in detail), 'The account details were wrong or showed too much')
  check((await admin(`/users?q=USERA-${suffix}@test.invalid`)).users.length === 1 && (await admin('/users?q=test.invalid')).users.length === 0, 'Finding a person by the full email does not work, or part of one is enough')
  check((await inbox(boss.token)).messages.length === 0 && (await request(backendUrl, '/api/conversations', { token: boss.token })).conversations.length === 0, 'The owner could see private chats')
  const openReport = (await admin('/reports')).reports.find(item => item.kind === 'user')
  // The owner reads exactly what was attached, in order, and sees which messages are proven real.
  check(openReport.evidence.map(item => `${item.content}|${item.verified}|${item.fromReporter}`).join() === 'burst 0|true|false,burst 1|true|false,I never wrote this|false|false', `The attached messages are wrong: ${JSON.stringify(openReport.evidence)}`)
  check(!('evidence' in mine.reports[0]) && !JSON.stringify(await admin('/reports')).includes('burst 3'), 'Messages that nobody attached reached the owner')
  await admin(`/reports/${openReport.id}`, { method: 'PATCH', body: { status: 'resolved' } })
  check((await request(backendUrl, '/api/reports/mine', { token: a.token })).reports[0].status === 'resolved', 'The reporter did not see the new status')

  // Time and storage: measured by the server, and only numbers.
  socketA.emit('app:active', { chatBytes: 'many', chatMessages: -5 })
  await delay(1200)
  socketA.emit('app:active', { chatBytes: 4096, chatMessages: 20, seconds: 99999 })
  await delay(300)
  const used = (await admin(`/users/${a.user.id}`)).user
  check(used.device.chatBytes === 4096 && used.device.chatMessages === 20 && used.activeSeconds >= 1 && used.activeSeconds < 30 && used.weekSeconds === used.activeSeconds, `Time or storage is wrong: ${JSON.stringify(used)}`)
  check(used.messagesSent >= 2 && used.storage.accountBytes > 0 && used.lastSeenAt, 'The numbers of one person are missing')

  // Location: only with the person's choice, never exact, and gone when they switch it off.
  const place = (method, body) => rawRequest(backendUrl, '/api/users/me/location', { method, token: a.token, ...(body ? { body: JSON.stringify(body) } : {}) })
  check(used.location === null && (await admin('/overview')).areas.length === 0, 'A location existed before anyone shared one')
  for (const body of [{}, { latitude: '19', longitude: 72 }, { latitude: 91, longitude: 0 }]) check((await place('PUT', body)).status === 400, `A bad location was accepted: ${JSON.stringify(body)}`)
  check((await place('PUT', { latitude: 19.07609, longitude: 72.87772 })).body.user.sharesLocation === true, 'Sharing a location failed')
  const shared = (await admin(`/users/${a.user.id}`)).user.location
  check(shared.latitude === 19.1 && shared.longitude === 72.9 && (await admin('/overview')).areas[0].people === 1, 'The location was kept exactly, or not at all')
  check(!JSON.stringify(await request(backendUrl, '/api/conversations', { token: b.token })).includes('19.1'), 'Another user could see the location')
  check((await place('DELETE')).body.user.sharesLocation === false && !(await User.findById(a.user.id).lean()).location, 'The location stayed after it was switched off')

  // Errors: the same bug is counted once, private values are removed, and a fixed bug that returns opens again.
  const sendError = body => rawRequest(backendUrl, '/api/errors', { method: 'POST', body: JSON.stringify(body) })
  const bug = number => ({ name: 'TypeError', message: `Cannot read 'map' of item ${number} for "secret words" of asha@test.invalid`, stack: `TypeError: secret words\n    at Feed (https://site.example/assets/index.js?token=abc:1:${number})`, place: 'chats', version: 'abc1234' })
  await sendError(bug(1)); await sendError(bug(22))
  const [filed, ...otherErrors] = (await admin('/errors')).errors
  check(otherErrors.length === 0 && filed.count === 2 && filed.source === 'browser' && filed.version === 'abc1234' && filed.message.includes("'map'") && filed.stack.includes('at Feed'), `The error was not filed correctly: ${JSON.stringify([filed, otherErrors])}`)
  for (const secret of ['secret words', 'asha@', 'token=abc']) check(!JSON.stringify(filed).includes(secret), `An error kept private data: ${secret}`)
  check((await sendError({})).status === 400, 'An empty error was accepted')
  await admin(`/errors/${filed.id}`, { method: 'PATCH', body: { status: 'fixed' } })
  check((await admin('/overview')).stats.openErrors === 0, 'A fixed error still counted as open')
  await sendError(bug(3))
  const returned = (await admin('/errors')).errors[0]
  check(returned.cameBack && returned.count === 3, 'A fixed bug that came back was not opened again')
  let reportsSent = 0
  while ((await sendError(bug(4))).status === 202 && reportsSent < 50) reportsSent++
  check(reportsSent <= 30, 'Error reports were not limited')

  // Suspending signs a user out everywhere at once. Restoring lets them back in.
  const closing = (socket, message) => Promise.race([new Promise(done => socket.once('disconnect', done)), delay(3000).then(() => { throw new Error(message) })])
  const statusOf = async token => (await rawRequest(backendUrl, '/api/conversations', { token })).status
  const closedAtC = closing(socketC, 'The suspended user stayed connected')
  await admin(`/users/${c.user.id}/suspend`, { method: 'POST' })
  await closedAtC
  check(await statusOf(c.token) === 401, 'A suspended user could still use the API')
  check((await connect(clientUrl, c.token).then(() => null, error => error))?.data?.code === 'INVALID_SESSION', 'A suspended user could reconnect')
  check((await request(backendUrl, `/api/users/search?q=userc_${suffix}`, { token: a.token })).users.length === 0, 'Search still showed a suspended user')
  check((await admin('/users?status=suspended')).users.map(user => user.id).join() === c.user.id, 'The filter for suspended users is wrong')
  await admin(`/users/${c.user.id}/restore`, { method: 'POST' })
  check(await statusOf(c.token) === 200, 'A restored user could not come back')

  // The owner's own account is safe from every button in the panel.
  for (const [method, path] of adminRoutes.filter(([method, path]) => method !== 'GET' && path.startsWith('/users/'))) {
    const { status } = await asAdmin(path.replace(b.user.id, boss.user.id), { method, adminToken, body: { username: `boss_${suffix}` } })
    check(status === 400, `${method} ${path} worked on the owner account`)
  }
  check((await asAdmin('/users/nobody/suspend', { method: 'POST', adminToken })).status === 404, 'An unknown user was accepted')

  // Fixing a profile, signing out, a temporary password, and deleting, all on an account with a chat.
  const dan = (await register('dan')).body
  const danChat = (await askChat(dan.token, a.user.id)) && (await chatWith(a.token, dan.user.id)).id
  await acceptChat(a.token, danChat)
  await sendMessage(socketA, danChat, 'waiting for dan')
  const renamedAtA = waitFor(socketA, 'user:updated', person => person.id === dan.user.id)
  await admin(`/users/${dan.user.id}`, { method: 'PATCH', body: { name: 'Dan Fixed', username: `dan2_${suffix}`, bio: '', role: 'owner' } })
  const renamed = await renamedAtA
  check(renamed.name === 'Dan Fixed' && !('email' in renamed) && (await admin(`/users/${dan.user.id}`)).user.role === 'user', 'Editing a profile went wrong')
  check((await asAdmin(`/users/${dan.user.id}`, { method: 'PATCH', adminToken, body: { name: 'Dan', username: `usera_${suffix}`, bio: '' } })).status === 409, 'A taken username was accepted in the panel')
  const danSocket = await connect(clientUrl, dan.token)
  const danClosed = closing(danSocket, 'Signing out left a connection open')
  await admin(`/users/${dan.user.id}/sign-out`, { method: 'POST' })
  await danClosed
  check(await statusOf(dan.token) === 401, 'A session survived "sign out everywhere"')
  const danLogin = secret => rawRequest(backendUrl, '/api/auth/login', { method: 'POST', body: JSON.stringify({ email: `dan-${suffix}@test.invalid`, password: secret }) })
  const danAgain = await danLogin(password)
  check(danAgain.status === 200, 'Signing out changed the password')
  const temporary = await admin(`/users/${dan.user.id}/temporary-password`, { method: 'POST' })
  check(temporary.headers.get('cache-control') === 'no-store', 'The temporary password could be stored by the browser')
  check(await statusOf(danAgain.body.token) === 401 && (await danLogin(password)).status === 401 && (await danLogin(temporary.password)).status === 200, 'The temporary password does not work')
  check((await asAdmin(`/users/${dan.user.id}`, { method: 'DELETE', adminToken })).status === 400 && await User.exists({ _id: dan.user.id }), 'An account was deleted without its username')
  const chatGoneAtA = waitFor(socketA, 'conversations:changed')
  await admin(`/users/${dan.user.id}`, { method: 'DELETE', body: { username: `dan2_${suffix}` } })
  await chatGoneAtA
  check(!(await User.exists({ _id: dan.user.id })) && !(await Conversation.exists({ 'members.userId': dan.user.id })) && !(await Message.exists({ conversationId: danChat })), 'Deleting an account left something behind')
  check((await chatWith(a.token, b.user.id)).status === 'accepted' && (await danLogin(temporary.password)).status === 401, 'Deleting an account touched another chat, or it can still sign in')

  // Settings for the whole website. Everyone may read them, only the owner may change them.
  const readSite = async () => (await request(backendUrl, '/api/site')).site
  const setSite = body => admin('/settings', { method: 'PATCH', body })
  check(JSON.stringify(await readSite()) === JSON.stringify({ signupsOpen: true, paused: false, announcement: '' }), 'The first settings are wrong')
  for (const body of [{ paused: 'yes' }, { signupsOpen: null }, { announcement: 5 }, { announcement: 'x'.repeat(201) }]) check((await asAdmin('/settings', { method: 'PATCH', adminToken, body })).status === 400, `A bad setting was accepted: ${JSON.stringify(body)}`)
  const announcedAtA = waitFor(socketA, 'site:changed')
  await setSite({ signupsOpen: false, announcement: ' Hello all ' })
  check((await announcedAtA).announcement === 'Hello all' && (await readSite()).signupsOpen === false, 'The settings did not reach everyone')
  check((await register('late')).status === 403, 'Someone registered while sign-ups were closed')
  await setSite({ signupsOpen: true, announcement: '' })
  const bossSocket = await connect(clientUrl, boss.token)
  const pausedAtA = closing(socketA, 'A user stayed connected while the website was paused')
  await setSite({ paused: true })
  await pausedAtA
  check(await statusOf(a.token) === 503 && (await register('late')).status === 503, 'A paused website could still be used')
  check((await connect(clientUrl, a.token).then(() => null, error => error))?.data?.code === 'PAUSED', 'A paused website accepted a connection')
  check(bossSocket.connected && await statusOf(boss.token) === 200, 'The owner was locked out by the pause')
  await setSite({ paused: false })
  check(await statusOf(a.token) === 200, 'People were signed out by the pause')
  socketA.connect()
  await waitFor(socketA, 'connect')

  // The log names every kind of action, newest first, and never a password.
  const log = [...(await admin('/activity')).actions, ...(await admin('/activity?page=1')).actions]
  for (const action of ['unlock', 'unlock-failed', 'suspend', 'restore', 'edit-profile', 'sign-out', 'temporary-password', 'delete', 'report', 'open-signups', 'close-signups', 'announcement', 'pause', 'resume', 'error-fixed']) check(log.some(item => item.action === action), `The log misses "${action}"`)
  check(!JSON.stringify(log).includes(temporary.password) && log[0].action === 'resume', 'The log is out of order or holds a password')

  // Losing the role, or a new password, locks the panel at once.
  check(await makeOwner(`userb2_${suffix}`) === 0 && (await asAdmin('/overview', { adminToken })).status === 403, 'A former owner could still open the panel')
  check(await makeOwner(`boss_${suffix}`) === 0 && (await asAdmin('/overview', { adminToken })).status === 200, 'The owner did not get the panel back')
  const newBoss = await request(backendUrl, '/api/auth/password', { method: 'POST', token: boss.token, body: JSON.stringify({ currentPassword: password, newPassword: `${password}2` }) })
  check((await asAdmin('/overview', { token: newBoss.token, adminToken })).status === 423, 'The panel stayed open after a password change')
  let guesses = 0
  while ((await asAdmin('/unlock', { method: 'POST', token: newBoss.token, body: { password: 'wrong-password' } })).status === 400 && guesses < 20) guesses++
  check(guesses <= 10, 'Guessing the admin password was not limited')

  // Changing the password ends every other session.
  const changePassword = body => rawRequest(backendUrl, '/api/auth/password', { method: 'POST', token: a.token, body: JSON.stringify(body) })
  const newPassword = `N-${randomUUID()}-bB8!`
  check((await changePassword({ currentPassword: 'wrong-password', newPassword })).status === 400, 'A wrong current password was accepted')
  check((await changePassword({ currentPassword: password, newPassword: 'short' })).status === 400, 'A short new password was accepted')
  const closedAtA = new Promise(done => socketA.once('disconnect', done))
  const changed = await changePassword({ currentPassword: password, newPassword })
  check(changed.status === 200, 'The password was not changed')
  await Promise.race([closedAtA, delay(3000).then(() => { throw new Error('An old connection survived the password change') })])
  check((await rawRequest(backendUrl, '/api/auth/me', { token: a.token })).status === 401 && (await rawRequest(backendUrl, '/api/auth/me', { token: login.token })).status === 401, 'An old token survived the password change')
  check((await rawRequest(backendUrl, '/api/auth/me', { token: changed.body.token })).status === 200, 'The new token does not work')
  const signIn = secret => rawRequest(backendUrl, '/api/auth/login', { method: 'POST', body: JSON.stringify({ email: `usera-${suffix}@test.invalid`, password: secret }) })
  check((await signIn(password)).status === 401 && (await signIn(newPassword)).status === 200, 'Login does not follow the new password')
  await connect(clientUrl, changed.body.token) // keeps a socket open for the stop test below

  // A forgotten password: the script sets a temporary one and ends every session.
  check(await runNode('src/scripts/resetPassword.js', 'nobody_here') === 1 && await runNode('src/scripts/resetPassword.js', `userc_${suffix}`) === 0, 'The password script failed')
  check((await rawRequest(backendUrl, '/api/auth/me', { token: c.token })).status === 401, 'An old session survived the password script')

  // The old SQLite data moves into MongoDB. The old file stays as it is, and a second run adds nothing.
  const old = new Database(oldDbPath)
  old.exec(`CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT, username TEXT, email TEXT, password_hash TEXT, avatar TEXT, created_at TEXT);
    CREATE TABLE conversations (id TEXT PRIMARY KEY, pair_key TEXT, created_at TEXT);
    CREATE TABLE conversation_participants (conversation_id TEXT, user_id TEXT);
    CREATE TABLE messages (id TEXT PRIMARY KEY, conversation_id TEXT, sender_id TEXT, content TEXT, created_at TEXT, delivered_at TEXT, read_at TEXT)`)
  const oldTime = second => `2026-01-01T00:00:0${second}.000Z`
  const addOldUser = old.prepare('INSERT INTO users VALUES (?, ?, ?, ?, ?, ?, ?)')
  for (const name of ['Olga', 'Omar']) addOldUser.run(`id-${name}`, name, `${name}_${suffix}`, `${name}-${suffix}@Test.invalid`, storedHash, 'O', oldTime(0))
  addOldUser.run('id-clash', 'Clash', `usera_${suffix}`, `clash-${suffix}@test.invalid`, storedHash, 'C', oldTime(0))
  old.prepare('INSERT INTO conversations VALUES (?, ?, ?)').run('old-chat', 'id-Olga:id-Omar', oldTime(0))
  for (const id of ['id-Olga', 'id-Omar']) old.prepare('INSERT INTO conversation_participants VALUES (?, ?)').run('old-chat', id)
  const oldIds = [randomUUID(), randomUUID()]
  const addOldMessage = old.prepare('INSERT INTO messages VALUES (?, ?, ?, ?, ?, ?, ?)')
  addOldMessage.run(oldIds[0], 'old-chat', 'id-Olga', 'old and read', oldTime(1), oldTime(2), oldTime(3))
  addOldMessage.run(oldIds[1], 'old-chat', 'id-Olga', 'old and unread', oldTime(4), null, null)
  old.close()
  const fileBefore = readFileSync(oldDbPath)
  check(await runNode('src/scripts/importSqlite.js', oldDbPath) === 0 && readFileSync(oldDbPath).equals(fileBefore), 'The import failed or changed the old file')
  const signInOld = name => request(backendUrl, '/api/auth/login', { method: 'POST', body: JSON.stringify({ email: `${name}-${suffix}@test.invalid`, password }) })
  const [olga, omar] = [await signInOld('olga'), await signInOld('omar')]
  const omarChat = await chatWith(omar.token, olga.user.id)
  check(omarChat.status === 'accepted' && omarChat.readUpTo === oldTime(1), 'The old chat was not copied correctly')
  for (const person of [olga, omar]) {
    check((await inbox(person.token)).messages.map(message => message.id).join() === oldIds.join(), 'The old messages do not wait for both people')
    await confirmReceived(await connect(clientUrl, person.token), ...oldIds)
  }
  check(await Message.countDocuments({ conversationId: 'old-chat' }) === 0, 'Old messages stayed on the server')
  check(await runNode('src/scripts/importSqlite.js', oldDbPath) === 0 && await Message.countDocuments({ conversationId: 'old-chat' }) === 0, 'A second import added messages again')
  check(!(await User.exists({ _id: 'id-clash' })) && (await signIn(newPassword)).status === 200, 'The import replaced an existing account')

  // The same server with the settings it has on Render.
  const website = 'https://novachat.example'
  const onlinePort = await freePort()
  const onlineUrl = `http://127.0.0.1:${onlinePort}`
  const onlineProcess = spawn(process.execPath, ['src/server.js'], { cwd: resolve(here, '..'), stdio: 'inherit', env: { ...process.env, NODE_ENV: 'production', PORT: String(onlinePort), HOST: '127.0.0.1', CLIENT_ORIGIN: `${website}/`, CLIENT_IP_HEADER: 'cf-connecting-ip', MONGODB_URI: mongo.getUri(), JWT_SECRET: randomUUID() } })
  processes.push(onlineProcess)
  await waitForHttp(`${onlineUrl}/api/health`, onlineProcess, 'Production server')
  for (const [origin, allowed] of [[website, website], ['https://other.example', null], ['http://localhost:5173', null]]) {
    const preflight = await fetch(`${onlineUrl}/api/auth/login`, { method: 'OPTIONS', headers: { origin, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type,authorization,x-admin-token' } })
    check(preflight.headers.get('access-control-allow-origin') === allowed, `In production the answer for the website ${origin} was wrong`)
  }
  const dana = { name: 'Dana', username: `dana_${suffix}`, email: `dana-${suffix}@test.invalid`, password }
  check((await rawRequest(onlineUrl, '/api/auth/register', { method: 'POST', body: JSON.stringify(dana) })).status === 201, 'Registration failed in production')
  check(await mongoose.connection.useDb('novachat').collection('users').countDocuments() === 1, 'An address without a database name did not use the database "novachat"')
  const guessFrom = async address => (await rawRequest(onlineUrl, '/api/auth/login', { method: 'POST', headers: { 'cf-connecting-ip': address, 'x-forwarded-for': randomUUID() }, body: JSON.stringify({ email: dana.email, password: 'wrong-password' }) })).status
  for (let attempt = 1; attempt <= 10; attempt++) check(await guessFrom('203.0.113.1') === 401, `Wrong production login ${attempt} should return 401`)
  check(await guessFrom('203.0.113.1') === 429 && await guessFrom('203.0.113.2') === 401, 'The login limit does not count each visitor separately in production')

  // Windows ends a process at once, so a clean stop can only be checked elsewhere.
  if (process.platform !== 'win32') {
    const stopped = new Promise(done => serverProcess.once('exit', done))
    serverProcess.kill('SIGTERM')
    check(await Promise.race([stopped, delay(4000).then(() => 'timeout')]) === 0, 'The server did not stop cleanly with open sockets')
  }

  console.log('PASS: start-up rules, Vite proxy/CORS, registration, bcrypt, login, search, chat requests, live two-way messaging, ticks, and deletion from the server after delivery.')
  console.log('PASS: 400 for bad input, security headers, malformed messages, outsider access, private online status, waiting messages, message and login limits, and invalid sessions.')
  console.log('PASS: declining and ending chats, profiles, reports, password change and reset, and the import of old SQLite data.')
  console.log('PASS: the admin panel: only the one owner, only after the password, every route and button, sign-ups, announcement, pause, and the activity log.')
  console.log('PASS: messages attached to reports, proof that they are real, time and storage per person, locations only by choice, and error reports without private data.')
  console.log('PASS: production settings: only your website is allowed, the database name, and login limits for each visitor.')
} catch (error) {
  console.error('FAIL:', error.message, error.cause?.message ?? '')
  process.exitCode = 1
} finally {
  for (const socket of clients) socket.disconnect()
  for (const child of processes) if (child.exitCode === null) child.kill()
  await Promise.all(processes.map(child => new Promise(resolveExit => {
    if (child.exitCode !== null) resolveExit()
    else { const timeout = setTimeout(resolveExit, 2000); child.once('exit', () => { clearTimeout(timeout); resolveExit() }) }
  })))
  await mongoose.disconnect()
  await mongo?.stop()
  try { unlinkSync(oldDbPath) } catch { /* the test may have stopped before this file was made */ }
}
