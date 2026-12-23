import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { existsSync, unlinkSync } from 'node:fs'
import { createServer as createNetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import Database from 'better-sqlite3'
import { io as createSocket } from 'socket.io-client'

const here = dirname(fileURLToPath(import.meta.url))
const suffix = randomUUID().slice(0, 8)
const password = `T-${randomUUID()}-aA9!`
const testDbPath = join(tmpdir(), `novachat-selftest-${suffix}.sqlite`)
const oldDbPath = join(tmpdir(), `novachat-selftest-${suffix}-old.sqlite`)
const oldBackupPath = oldDbPath.replace('.sqlite', '.before-profiles.sqlite')
const clients = []
const processes = []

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
async function rawRequest(baseUrl, path, { token, ...options } = {}) {
  const response = await fetch(`${baseUrl}${path}`, { ...options, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) } })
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

async function runServerOnce(env) {
  const child = spawn(process.execPath, ['src/server.js'], { cwd: resolve(here, '..'), stdio: 'ignore', env: { ...process.env, DB_PATH: testDbPath, HOST: '127.0.0.1', ...env } })
  processes.push(child)
  return Promise.race([new Promise(done => child.once('exit', done)), delay(8000).then(() => 'still running')])
}

try {
  for (const JWT_SECRET of ['', 'dev-only-change-me', 'replace-with-a-long-random-secret']) {
    const exitCode = await runServerOnce({ JWT_SECRET, PORT: String(await freePort()) })
    check(exitCode === 1, `The server must refuse to start with JWT_SECRET "${JWT_SECRET}", got ${exitCode}`)
  }

  const backendPort = await freePort()
  const frontendPort = await freePort()
  const backendUrl = `http://127.0.0.1:${backendPort}`
  const clientUrl = `http://127.0.0.1:${frontendPort}`
  const serverProcess = spawn(process.execPath, ['src/server.js'], { cwd: resolve(here, '..'), stdio: 'inherit', env: { ...process.env, PORT: String(backendPort), HOST: '127.0.0.1', DB_PATH: testDbPath, JWT_SECRET: randomUUID() } })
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
  const testDb = new Database(testDbPath, { readonly: true })
  const storedHash = testDb.prepare('SELECT password_hash AS passwordHash FROM users WHERE id = ?').get(a.user.id)?.passwordHash
  testDb.close()
  if (!storedHash?.startsWith('$2') || storedHash === password) throw new Error('The password was not stored as a bcrypt hash')

  const duplicate = await fetch(`${clientUrl}/api/auth/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Duplicate User', username: `other_${suffix}`, email: `usera-${suffix}@test.invalid`, password }) })
  if (duplicate.status !== 409) throw new Error(`Duplicate email should return 409, got ${duplicate.status}`)
  const login = await request(clientUrl, '/api/auth/login', { method: 'POST', body: JSON.stringify({ email: `usera-${suffix}@test.invalid`, password }) })
  if (login.user.id !== a.user.id || !login.token) throw new Error('Login did not return the registered account and an authenticated token')

  const search = await request(clientUrl, `/api/users/search?q=userb_${suffix}`, { token: a.token })
  if (!search.users.some(person => person.id === b.user.id) || search.users.some(person => person.id === a.user.id)) throw new Error('Account search did not return only the other account')
  const created = await request(clientUrl, '/api/conversations', { method: 'POST', token: a.token, body: JSON.stringify({ userId: b.user.id }) })
  const conversationId = created.conversation.id
  const socketA = await connect(clientUrl, a.token)
  const socketB = await connect(clientUrl, b.token)

  const receivedByA = waitFor(socketA, 'message:new', message => message.conversationId === conversationId && message.senderId === a.user.id)
  const receivedByB = waitFor(socketB, 'message:new', message => message.conversationId === conversationId && message.senderId === a.user.id)
  await new Promise((resolveAck, reject) => socketA.emit('message:send', { conversationId, content: 'Hello from account A', senderId: b.user.id }, result => result?.error ? reject(new Error(result.error)) : resolveAck(result)))
  const firstAtA = await receivedByA
  const firstAtB = await receivedByB
  if (firstAtA.id !== firstAtB.id) throw new Error('The two sockets received different message IDs')

  const readReceipt = waitFor(socketA, 'message:status', status => status.conversationId === conversationId && status.status === 'read')
  socketB.emit('message:read', { conversationId })
  await readReceipt
  const replyAtA = waitFor(socketA, 'message:new', message => message.conversationId === conversationId && message.senderId === b.user.id)
  const sentReply = await new Promise((resolveAck, reject) => socketB.emit('message:send', { conversationId, content: 'Hello back from account B' }, result => result?.error ? reject(new Error(result.error)) : resolveAck(result)))
  await replyAtA
  await request(clientUrl, `/api/conversations/${conversationId}/read`, { method: 'POST', token: a.token })
  const history = await request(clientUrl, `/api/conversations/${conversationId}/messages`, { token: login.token })
  if (history.messages.length !== 2 || history.messages[1].id !== sentReply.message.id) throw new Error('Conversation history did not persist after re-authentication')

  // Bad input gets a 400, never a 500.
  for (const [label, path, options] of [
    ['broken JSON', '/api/auth/login', { method: 'POST', body: '{"email":' }],
    ['no body on login', '/api/auth/login', { method: 'POST' }],
    ['no body on register', '/api/auth/register', { method: 'POST' }],
    ['a list instead of an object', '/api/auth/register', { method: 'POST', body: '[]' }],
    ['no body on new conversation', '/api/conversations', { method: 'POST', token: a.token }],
    ['a null character in the email', '/api/auth/register', { method: 'POST', body: JSON.stringify({ name: 'Null', username: `null_${suffix}`, email: `a\u0000${suffix}@test.invalid`, password }) }],
    ['a password over 72 bytes', '/api/auth/register', { method: 'POST', body: JSON.stringify({ name: 'Long', username: `long_${suffix}`, email: `long-${suffix}@test.invalid`, password: '😀'.repeat(19) }) }],
    ['an unknown "before" message', `/api/conversations/${conversationId}/messages?before=nope`, { token: a.token }],
  ]) {
    const { status } = await rawRequest(backendUrl, path, options)
    check(status === 400, `Expected 400 for ${label}, got ${status}`)
  }
  const { headers } = await rawRequest(backendUrl, '/api/health')
  check(headers.get('x-content-type-options') === 'nosniff' && !headers.has('x-powered-by'), 'Security headers are missing')

  // Messages that used to stop the whole server.
  for (const payload of [undefined, null, 'text', 42, [], { conversationId, content: { a: 1 } }, { conversationId, content: '\u0000abc' }]) {
    const answer = await emitWithReply(socketA, 'message:send', payload)
    check(answer.error, `A malformed message was accepted: ${JSON.stringify(payload)}`)
  }
  const oddReply = waitFor(socketB, 'message:new', message => message.content === 'reply is not a function')
  socketA.emit('message:send', { conversationId, content: 'reply is not a function' }, 'not a function')
  await oddReply
  for (const event of ['message:read', 'typing:set']) socketA.emit(event, null, 'not a function')
  check((await rawRequest(backendUrl, '/api/health')).status === 200 && serverProcess.exitCode === null, 'The server did not survive malformed messages')

  // A third user has no access to the chat and learns nothing about who is online.
  const c = await request(clientUrl, '/api/auth/register', { method: 'POST', body: JSON.stringify({ name: 'Test User C', username: `userc_${suffix}`, email: `userc-${suffix}@test.invalid`, password }) })
  check((await rawRequest(backendUrl, `/api/conversations/${conversationId}/messages`, { token: c.token })).status === 404, 'A stranger could read the chat')
  check((await rawRequest(backendUrl, `/api/conversations/${conversationId}/read`, { method: 'POST', token: c.token })).status === 404, 'A stranger could mark the chat as read')
  const socketC = await connect(clientUrl, c.token)
  check((await emitWithReply(socketC, 'message:send', { conversationId, content: 'let me in' })).error, 'A stranger could send into the chat')
  const strangerSearch = await request(clientUrl, `/api/users/search?q=userb_${suffix}`, { token: c.token })
  check(strangerSearch.users.length === 1 && !('online' in strangerSearch.users[0]), 'Search showed online status to a stranger')
  const friendSearch = await request(clientUrl, `/api/users/search?q=userb_${suffix}`, { token: a.token })
  check(friendSearch.users[0].online === true, 'Search hid online status from a chat partner')

  // Going offline and online again: only the chat partner hears about it, and waiting messages become delivered.
  const seenByC = collect(socketC, 'presence:update', 2500)
  const offlineAtA = waitFor(socketA, 'presence:update', event => event.userId === b.user.id && !event.online)
  socketB.disconnect()
  await offlineAtA
  const waiting = await emitWithReply(socketA, 'message:send', { conversationId, content: 'Are you there?' })
  check(waiting.message.deliveredAt === null, 'A message to an offline user was marked delivered')
  const onlineAtA = waitFor(socketA, 'presence:update', event => event.userId === b.user.id && event.online)
  const deliveredAtA = waitFor(socketA, 'message:status', event => event.conversationId === conversationId && event.status === 'delivered')
  await connect(clientUrl, b.token)
  await Promise.all([onlineAtA, deliveredAtA])
  const afterReturn = await request(clientUrl, `/api/conversations/${conversationId}/messages`, { token: a.token })
  check(afterReturn.messages.at(-1).id === waiting.message.id && afterReturn.messages.at(-1).deliveredAt, 'The waiting message was not saved as delivered')
  check(!(await seenByC).some(event => event.userId !== c.user.id), 'A stranger received online updates')

  // Older messages load page by page, in order, with none missing or repeated.
  const seed = new Database(testDbPath)
  const insert = seed.prepare('INSERT INTO messages (id, conversation_id, sender_id, content, created_at) VALUES (?, ?, ?, ?, ?)')
  const sameMoment = new Date(Date.now() - 60_000).toISOString() // equal times are the hard case for paging
  for (let index = 0; index < 120; index++) insert.run(randomUUID(), conversationId, a.user.id, `old ${index}`, sameMoment)
  seed.close()
  const total = afterReturn.messages.length + 120
  const paged = []
  for (let before = '', hasMore = true, pages = 0; hasMore; pages++) {
    check(pages < 10, 'Paging never ended')
    const page = await request(clientUrl, `/api/conversations/${conversationId}/messages?before=${before}`, { token: a.token })
    check(page.messages.length <= 50, 'A page held more than 50 messages')
    paged.unshift(...page.messages)
    before = page.messages[0].id
    hasMore = page.hasMore
  }
  check(paged.length === total && new Set(paged.map(message => message.id)).size === total, `Paging returned ${paged.length} of ${total} messages`)

  // Speed limits.
  const chatWithC = (await request(clientUrl, '/api/conversations', { method: 'POST', token: c.token, body: JSON.stringify({ userId: a.user.id }) })).conversation.id
  const burst = await Promise.all(Array.from({ length: 15 }, (_, index) => emitWithReply(socketC, 'message:send', { conversationId: chatWithC, content: `burst ${index}` })))
  const accepted = burst.filter(answer => answer.message).map(answer => answer.message)
  check(accepted.length === 10 && burst.at(-1).error?.includes('too quickly'), `The message limit let ${accepted.length} of 15 through`)
  check(accepted.every((message, index) => index === 0 || message.createdAt > accepted[index - 1].createdAt), 'Fast messages were saved out of order')
  const wrongLogin = () => rawRequest(backendUrl, '/api/auth/login', { method: 'POST', body: JSON.stringify({ email: `userc-${suffix}@test.invalid`, password: 'wrong-password' }) })
  for (let attempt = 1; attempt <= 10; attempt++) check((await wrongLogin()).status === 401, `Wrong login ${attempt} should return 401`)
  check((await wrongLogin()).status === 429, 'The 11th wrong login was not limited')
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

  // Dashboard numbers, compared with the messages themselves.
  const { stats } = await request(backendUrl, '/api/users/me/stats', { token: a.token })
  const count = (sql, ...values) => { const reader = new Database(testDbPath, { readonly: true }); try { return reader.prepare(sql).get(...values).n } finally { reader.close() } }
  check(stats.chats === 2, `Expected 2 chats, got ${stats.chats}`)
  check(stats.sent === count('SELECT COUNT(*) AS n FROM messages WHERE sender_id = ?', a.user.id), 'The sent count is wrong')
  check(stats.received === 11 && stats.unread === 10, `Expected 11 received and 10 unread, got ${stats.received} and ${stats.unread}`)

  // Reports.
  const report = (token, body) => rawRequest(backendUrl, '/api/reports', { method: 'POST', token, body: JSON.stringify(body) })
  const aboutC = { kind: 'user', userId: c.user.id, reason: 'spam', details: 'Sends too much' }
  check((await report(a.token, aboutC)).status === 201 && (await report(a.token, aboutC)).status === 409, 'Reporting a user failed, or a repeat was accepted')
  check((await report(b.token, { kind: 'bug', details: 'The button does nothing' })).status === 201, 'Reporting a bug failed')
  for (const body of [{}, { kind: 'bug', details: 'short' }, { ...aboutC, reason: 'none' }, { ...aboutC, userId: a.user.id }]) check((await report(a.token, body)).status === 400, `A bad report was accepted: ${JSON.stringify(body)}`)
  const mine = await request(backendUrl, '/api/reports/mine', { token: a.token })
  check(mine.reports.length === 1 && mine.reports[0].status === 'open', 'My reports did not list exactly my own report')

  // Admin rules. Registration cannot create an admin, the script can.
  const boss = await request(clientUrl, '/api/auth/register', { method: 'POST', body: JSON.stringify({ name: 'Test Admin', username: `boss_${suffix}`, email: `boss-${suffix}@test.invalid`, password, role: 'admin' }) })
  check(boss.user.role === 'user', 'Registration created an administrator')
  const adminPaths = [['GET', '/stats'], ['GET', '/users'], ['GET', '/reports'], ['POST', `/users/${b.user.id}/suspend`], ['POST', `/users/${b.user.id}/restore`], ['PATCH', '/reports/any']]
  for (const [method, path] of adminPaths) {
    check((await rawRequest(backendUrl, `/api/admin${path}`, { method, token: boss.token })).status === 403, `A normal user reached ${method} /api/admin${path}`)
    check((await rawRequest(backendUrl, `/api/admin${path}`, { method })).status === 401, `A signed-out visitor reached ${method} /api/admin${path}`)
  }
  const runScript = (role, username) => new Promise(done => spawn(process.execPath, ['src/scripts/setAdmin.js', role, username], { cwd: resolve(here, '..'), stdio: 'ignore', env: { ...process.env, DB_PATH: testDbPath } }).once('exit', done))
  check(await runScript('admin', 'nobody_here') === 1 && await runScript('admin', `boss_${suffix}`) === 0, 'The admin script failed')
  const admin = (path, options = {}) => request(backendUrl, `/api/admin${path}`, { token: boss.token, ...options })
  const adminStats = (await admin('/stats')).stats
  check(adminStats.total === 4 && adminStats.suspended === 0 && adminStats.openReports === 2 && adminStats.online === 3, `Wrong admin numbers: ${JSON.stringify(adminStats)}`)
  const adminAnswers = JSON.stringify([adminStats, await admin('/users'), await admin('/reports')])
  for (const secret of ['Hello from account A', 'burst 1', 'old 1', 'password', '@test.invalid', conversationId]) check(!adminAnswers.includes(secret), `An admin answer contained private data: ${secret}`)
  check((await rawRequest(backendUrl, `/api/conversations/${conversationId}/messages`, { token: boss.token })).status === 404, 'An administrator could read a private chat')
  const openReport = (await admin('/reports')).reports.find(item => item.kind === 'user')
  await admin(`/reports/${openReport.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'resolved' }) })
  check((await request(backendUrl, '/api/reports/mine', { token: a.token })).reports[0].status === 'resolved', 'The reporter did not see the new status')

  // Suspending signs a user out everywhere at once. Restoring lets them back in.
  const closedAtC = new Promise(done => socketC.once('disconnect', done))
  await admin(`/users/${c.user.id}/suspend`, { method: 'POST' })
  await Promise.race([closedAtC, delay(3000).then(() => { throw new Error('The suspended user stayed connected') })])
  check((await rawRequest(backendUrl, '/api/conversations', { token: c.token })).status === 401, 'A suspended user could still use the API')
  check((await connect(clientUrl, c.token).then(() => null, error => error))?.data?.code === 'INVALID_SESSION', 'A suspended user could reconnect')
  check((await request(backendUrl, `/api/users/search?q=userc_${suffix}`, { token: a.token })).users.length === 0, 'Search still showed a suspended user')
  check((await rawRequest(backendUrl, `/api/admin/users/${boss.user.id}/suspend`, { method: 'POST', token: boss.token })).status === 400, 'An administrator could suspend themselves')
  await admin(`/users/${c.user.id}/restore`, { method: 'POST' })
  check((await rawRequest(backendUrl, '/api/conversations', { token: c.token })).status === 200, 'A restored user could not come back')
  check(await runScript('user', `boss_${suffix}`) === 0 && (await rawRequest(backendUrl, '/api/admin/stats', { token: boss.token })).status === 403, 'Removing the admin role did not work at once')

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

  // A database from before Phase 3 is upgraded with its data kept, and copied first.
  const old = new Database(oldDbPath)
  old.exec(`CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT NOT NULL, username TEXT NOT NULL COLLATE NOCASE UNIQUE, email TEXT NOT NULL COLLATE NOCASE UNIQUE, password_hash TEXT NOT NULL, avatar TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT '2026-01-01T00:00:00.000Z')`)
  old.prepare('INSERT INTO users (id, name, username, email, password_hash, avatar) VALUES (?, ?, ?, ?, ?, ?)').run('old-user', 'Old User', 'olduser', 'old@test.invalid', storedHash, 'OU')
  old.close()
  const oldPort = await freePort()
  const oldServer = spawn(process.execPath, ['src/server.js'], { cwd: resolve(here, '..'), stdio: 'ignore', env: { ...process.env, PORT: String(oldPort), HOST: '127.0.0.1', DB_PATH: oldDbPath, JWT_SECRET: randomUUID() } })
  processes.push(oldServer)
  await waitForHttp(`http://127.0.0.1:${oldPort}/api/health`, oldServer, 'Server with an old database')
  const oldLogin = await request(`http://127.0.0.1:${oldPort}`, '/api/auth/login', { method: 'POST', body: JSON.stringify({ email: 'old@test.invalid', password }) })
  check(oldLogin.user.username === 'olduser' && oldLogin.user.bio === '' && oldLogin.user.role === 'user', 'The old account was not upgraded correctly')
  check(existsSync(oldBackupPath), 'No copy of the old database was made')

  // Windows ends a process at once, so a clean stop can only be checked elsewhere.
  if (process.platform !== 'win32') {
    const stopped = new Promise(done => serverProcess.once('exit', done))
    serverProcess.kill('SIGTERM')
    check(await Promise.race([stopped, delay(4000).then(() => 'timeout')]) === 0, 'The server did not stop cleanly with open sockets')
  }

  console.log('PASS: health, Vite proxy/CORS, registration, bcrypt, duplicate rejection, login, search, conversation creation, live two-way messaging, read receipts, and persisted history.')
  console.log('PASS: JWT_SECRET check, 400 for bad input, security headers, malformed messages, outsider access, private online status, delivery after reconnect, older messages, message and login limits, and invalid sessions.')
  console.log('PASS: profiles, dashboard numbers, reports, admin rules and privacy, the admin script, suspend and restore, password change ending old sessions, and the database upgrade.')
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
  for (const path of [testDbPath, oldDbPath, oldBackupPath]) {
    for (const ending of ['', '-shm', '-wal']) { try { unlinkSync(`${path}${ending}`) } catch { /* temporary database file may not exist */ } }
  }
}
