import dotenv from 'dotenv'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// Resolve configuration from server/.env regardless of which directory starts Node.
const here = dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: resolve(here, '../.env') })

const [expressModule, corsModule, httpModule, socketModule, authModule, userModule, conversationModule, middlewareModule, messagingModule, databaseModule, errorsModule, helmetModule, reportModule, adminModule, messageModule, envModule, siteModule, errorRouteModule, errorServiceModule] = await Promise.all([
  import('express'), import('cors'), import('node:http'), import('socket.io'),
  import('./routes/auth.js'), import('./routes/users.js'), import('./routes/conversations.js'),
  import('./middleware/auth.js'), import('./sockets/messaging.js'), import('./config/database.js'),
  import('./middleware/errors.js'), import('helmet'),
  import('./routes/reports.js'), import('./routes/admin.js'),
  import('./routes/messages.js'), import('./config/env.js'), import('./routes/site.js'),
  import('./routes/errors.js'), import('./services/errors.js'),
])

const express = expressModule.default
const cors = corsModule.default
const { createServer } = httpModule
const { Server } = socketModule
const app = express()

const configuredOrigins = (process.env.CLIENT_ORIGIN || 'http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174,http://127.0.0.1:5174')
  .split(',').map(origin => origin.trim().replace(/\/+$/, '')).filter(Boolean) // browsers send no slash at the end
if (process.env.NODE_ENV === 'production' && !process.env.CLIENT_ORIGIN) {
  console.warn('[NovaChat] Warning: CLIENT_ORIGIN is missing, so no website can use this server. Set it to the address of your website.')
}
function isAllowedOrigin(origin) {
  if (!origin || configuredOrigins.includes(origin)) return true
  if (process.env.NODE_ENV === 'production') return false
  try {
    const url = new URL(origin)
    return url.protocol === 'http:' && ['localhost', '127.0.0.1', '::1', '[::1]'].includes(url.hostname)
  } catch { return false }
}
const checkOrigin = (origin, callback) => callback(null, isAllowedOrigin(origin))
const httpServer = createServer(app)
// Node closes idle connections after 5 seconds. A request sent at that very moment would fail,
// so stay open longer than the hosting service or browser in front does.
httpServer.keepAliveTimeout = 120_000
httpServer.headersTimeout = 125_000
const io = new Server(httpServer, { cors: { origin: checkOrigin, methods: ['GET', 'POST'] }, maxHttpBufferSize: 64 * 1024 })
const onlineUsers = new Map()
app.set('io', io)
app.set('onlineUsers', onlineUsers)
app.use(helmetModule.default()) // secure HTTP headers
app.use(cors({ origin: checkOrigin, maxAge: 3600 }))
// A report can hold 50 messages, which need more room than anything else does.
app.use('/api/reports', express.json({ limit: '1mb' }))
app.use(express.json({ limit: '16kb' }))
// Without a JSON body Express leaves req.body undefined. An empty object lets each
// route's own checks answer 400.
app.use((req, _res, next) => { req.body ??= {}; next() })
app.get('/api/health', (_req, res) => res.json({ status: 'ok', service: 'novachat-api' }))
app.use('/api/site', siteModule.default)
app.use('/api/errors', errorRouteModule.default)
app.use('/api/auth', authModule.default)
app.use('/api/users', userModule.default)
app.use('/api/conversations', conversationModule.default)
app.use('/api/messages', messageModule.default)
app.use('/api/reports', reportModule.default)
app.use('/api/admin', adminModule.default)
app.use(errorsModule.handleErrors)
io.use(middlewareModule.authenticateSocket)
messagingModule.installMessaging(io, onlineUsers)

const port = Number(process.env.PORT) || 3001
const host = process.env.HOST || (process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1')
httpServer.on('error', error => {
  if (error.code === 'EADDRINUSE') console.error(`[NovaChat] Port ${port} is already in use. Stop the process using it or set PORT to another available port.`)
  else console.error('[NovaChat] Server startup error:', error)
  process.exit(1)
})
try {
  await databaseModule.connectDatabase(envModule.mongoUri)
} catch (error) {
  console.error(databaseModule.explainConnectionError(error))
  process.exit(1)
}
httpServer.listen(port, host, () => console.log(`[NovaChat] API and Socket.IO listening at http://${host}:${port}; MongoDB connected.`))

// io.close() also disconnects open sockets. httpServer.close() alone would wait for them forever.
function shutDown() {
  setTimeout(() => process.exit(1), 5000).unref()
  io.close(async () => { await databaseModule.closeDatabase(); process.exit(0) })
}
// A mistake that no request caught. Node stops by default, and the hosting service starts it again.
// This does the same, but files the error first.
process.on('uncaughtException', error => {
  errorServiceModule.reportServerError('server', error)
  setTimeout(() => process.exit(1), 1000)
})
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, shutDown)
