# NovaChat

NovaChat keeps its existing React, TypeScript, and Vite client and adds an Express, SQLite, JWT, and Socket.IO service for private one-to-one messaging.

## Run locally

Use two terminals.

### Backend

```powershell
cd E:\NovaChat\server
Copy-Item .env.example .env
```

Set `JWT_SECRET` in `server\.env` to a long, random secret. The server refuses to start while it is missing or still the example value. Create one with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`. In local development the backend binds only to `127.0.0.1`; set `HOST=0.0.0.0` only when you need other devices on your network to reach it. Then start the API:

```powershell
npm install
npm run dev
```

The API and Socket.IO server listen on `http://127.0.0.1:3001`. SQLite initializes before the server accepts requests and creates `server\data\novachat.sqlite` automatically. The health check is `GET /api/health` and returns `{"status":"ok","service":"novachat-api"}`.

### Frontend

```powershell
cd E:\NovaChat\client
npm install
npm run dev
```

Open the Vite URL, normally `http://localhost:5173` or `http://127.0.0.1:5173`. HTTP requests under `/api` and Socket.IO under `/socket.io` use Vite's same-origin proxy to reach the backend, including when Vite selects port 5174. Set `VITE_API_PROXY_TARGET` in `client\.env` if the backend uses another port. For direct connections, set `VITE_API_URL` and `VITE_SOCKET_URL`; in that mode, add the exact frontend origin to `CLIENT_ORIGIN` in `server\.env`.

## Database

- `users`: account profile fields, bio, role, suspension time, unique case-insensitive email and username, bcrypt password hash, and a token version that ends old sessions when it changes.
- `conversations`: one-to-one conversation rows with a unique, sorted participant pair key.
- `conversation_participants`: conversation membership with foreign keys and a composite primary key.
- `messages`: sender, content, creation time, delivery time, and read time. Conversation and timestamp indexes support history retrieval.
- `reports`: reports about a user or a bug, with their status.

An older database is upgraded when the server starts. A copy named `novachat.before-profiles.sqlite` is saved next to it first.

SQLite foreign keys and WAL mode are enabled. User passwords are bcrypt-hashed and never returned by the API.

## HTTP API

All private routes require `Authorization: Bearer <JWT>`.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Server health |
| POST | `/api/auth/register` | Register and sign in a new user |
| POST | `/api/auth/login` | Sign in with email and password |
| GET | `/api/auth/me` | Get the authenticated profile |
| POST | `/api/auth/password` | Change the password; ends all other sessions and returns a new token |
| PATCH | `/api/users/me` | Edit your name, username and bio |
| GET | `/api/users/me/stats` | Your chats, sent, received and unread counts |
| POST | `/api/reports` | Report a user (`kind: "user"`, `userId`, `reason`, `details`) or a bug (`kind: "bug"`, `details`) |
| GET | `/api/reports/mine` | Reports you sent and their status |
| GET | `/api/users/search?q=...` | Search other registered users by name or username |
| GET | `/api/conversations` | List the user's conversations |
| POST | `/api/conversations` | Create or retrieve a one-to-one conversation (`{ "userId": "..." }`) |
| GET | `/api/conversations/:id/messages` | Load a page of history, oldest first, as `{ messages, hasMore }`. `before` is the id of the oldest message you have; `limit` is 1–100 (default 50) |
| POST | `/api/conversations/:id/read` | Mark received messages as read |

Administrator routes answer 403 to everyone else:

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/admin/stats` | User counts and the number of open reports |
| GET | `/api/admin/users?q=&status=suspended&page=` | List accounts |
| POST | `/api/admin/users/:id/suspend`, `/restore` | Suspend or restore an account |
| GET | `/api/admin/reports?status=&page=` | List reports |
| PATCH | `/api/admin/reports/:id` | Set the status to `open`, `resolved` or `dismissed` |

Socket.IO also requires the JWT in the handshake auth payload (`{ token }`). Client events are `message:send`, `message:read`, and `typing:set`; server events include `message:new`, `message:status`, `typing:update`, `user:updated`, and `presence:update`. Conversation membership is checked before private message and typing events are accepted. `presence:update` goes only to people who share a chat with that user. A rejected session arrives as a `connect_error` with `data.code` set to `INVALID_SESSION`.

## Administrators

Registration never creates an administrator. Register an account normally, then run this on the server:

```powershell
cd E:\NovaChat\server
npm run make-admin your_username
```

`npm run remove-admin your_username` takes the role away. Administrators see accounts and reports. The admin routes never read messages or conversations. Whoever runs the server can still open the database file itself, because messages are not end-to-end encrypted.

## Limits

| Action | Limit |
| --- | --- |
| Failed sign-ins | 10 per email and address, and 50 per address, every 15 minutes |
| New accounts | 20 per address every hour |
| Wrong current password | 10 per user every 15 minutes |
| Reports | 10 per user every hour |
| Messages | 10 per user every 10 seconds, up to 4000 characters each |

Going over an HTTP limit returns 429. The counters are kept in memory, so they reset when the server restarts.

## Verification

```powershell
cd E:\NovaChat\client
npm run build

cd E:\NovaChat\server
npm run selftest
```

The self-test starts an isolated backend and Vite server with a temporary SQLite database, creates two accounts with generated test passwords, checks the health endpoint and local proxy/CORS, rejects a duplicate email, logs in, searches users, creates a conversation, exchanges messages over two authenticated sockets, checks a read receipt, and confirms persisted history after re-authentication. It also checks the `JWT_SECRET` start-up rule, 400 answers for bad input, malformed socket messages, access by a third user, private online status, delivery after a reconnect, older-message paging, the limits above, profiles, dashboard numbers, reports, administrator rules, suspension, password changes, and the database upgrade. It does not add test accounts to the normal application database.

## Current scope

Registration, login, persistent sessions, user search, one-to-one conversations, message history, live delivery, online presence, typing status, delivery/read checks, profiles, password change, a personal dashboard, reports, administration, and logout are connected to the backend. File/image attachments, voice/video calls, and notification preferences are not implemented, so the interface does not show buttons for them.
