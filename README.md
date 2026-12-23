# NovaChat

NovaChat keeps its existing React, TypeScript, and Vite client and adds an Express, MongoDB, JWT, and Socket.IO service for private one-to-one messaging.

Live app: https://novachat-wheat.vercel.app. After a quiet time the free server needs about a minute to wake up.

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

The API and Socket.IO server listen on `http://127.0.0.1:3001`. The health check is `GET /api/health` and returns `{"status":"ok","service":"novachat-api"}`.

Without a `MONGODB_URI` in `server\.env`, `npm run dev` also starts a private MongoDB on port 27018 and keeps its data in `server\data\mongo`. The first start downloads MongoDB 8.0, which can take several minutes. Later starts need no download. To use MongoDB Atlas instead, set `MONGODB_URI` as shown in `.env.example`.

### Frontend

```powershell
cd E:\NovaChat\client
npm install
npm run dev
```

Open the Vite URL, normally `http://localhost:5173` or `http://127.0.0.1:5173`. HTTP requests under `/api` and Socket.IO under `/socket.io` use Vite's same-origin proxy to reach the backend, including when Vite selects port 5174. Set `VITE_API_PROXY_TARGET` in `client\.env` if the backend uses another port. For direct connections, set `VITE_API_URL` (Socket.IO then uses the same server); in that mode, add the exact frontend origin to `CLIENT_ORIGIN` in `server\.env`.

## Database

MongoDB collections, described in `server\src\models`:

- `users`: profile, bio, role, suspension time, unique email and username, bcrypt password hash, and a token version that ends old sessions when it changes.
- `conversations`: one document for each pair of people, with its status (`pending`, `accepted` or `closed`) and how far each person has received and read.
- `messages`: only messages that still wait for someone.
- `reports`: reports about a user or a bug, with their status.

### Where messages are kept

1. The sender's message is saved in `messages` and sent to the other person.
2. The other person's browser saves it in IndexedDB, then confirms it.
3. The server deletes its copy. A message that nobody collects is deleted after 30 days.

So the server has no chat history. Saved chats exist only in the browser that received them. They do not appear on a second device, and clearing the browser data deletes them. Safari may delete them by itself after seven days without a visit. In **Your account > Dashboard** each user chooses to save chats on the device or to clear them whenever the page closes. In "clear" mode only unread messages are written to the disk.

### Old SQLite data

```powershell
cd E:\NovaChat\server
npm run import-sqlite
```

This copies accounts, chats, messages and reports from `data\novachat.sqlite`, or from the path you add at the end. The SQLite file is only read. Running it twice adds nothing twice. Both people receive the old messages on the next device they sign in on.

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
| POST | `/api/reports` | Report a user (`kind: "user"`, `userId`, `reason`, `details`) or a bug (`kind: "bug"`, `details`) |
| GET | `/api/reports/mine` | Reports you sent and their status |
| GET | `/api/users/search?q=...` | Search other registered users by name or username |
| GET | `/api/conversations` | List your chats and chat requests |
| POST | `/api/conversations` | Send a chat request (`{ "userId": "..." }`), or accept the one that person already sent |
| POST | `/api/conversations/:id/accept` | Accept a request you received |
| DELETE | `/api/conversations/:id` | Decline a request, take back your own, or end a chat |
| GET | `/api/messages/waiting` | Messages that have not reached your device yet, oldest first, as `{ messages, hasMore }` |

After someone declines a request or ends a chat, only that person can send the next request.

Administrator routes answer 403 to everyone else:

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/admin/stats` | User counts and the number of open reports |
| GET | `/api/admin/users?q=&status=suspended&page=` | List accounts |
| POST | `/api/admin/users/:id/suspend`, `/restore` | Suspend or restore an account |
| GET | `/api/admin/reports?status=&page=` | List reports |
| PATCH | `/api/admin/reports/:id` | Set the status to `open`, `resolved` or `dismissed` |

Socket.IO also requires the JWT in the handshake auth payload (`{ token }`). Client events are `message:send` (with an id made on the device), `message:received`, `message:read`, and `typing:set`; server events include `message:new`, `message:status`, `conversations:changed`, `typing:update`, `user:updated`, and `presence:update`. Conversation membership is checked before private message and typing events are accepted. `presence:update` goes only to people with an accepted chat with that user. A rejected session arrives as a `connect_error` with `data.code` set to `INVALID_SESSION`.

## Administrators

Registration never creates an administrator. Register an account normally, then run this on the server:

```powershell
cd E:\NovaChat\server
npm run make-admin your_username
```

`npm run remove-admin your_username` takes the role away. Administrators see accounts and reports. The admin routes never read messages or conversations. Whoever runs the server can still read messages that wait in the database, because messages are not end-to-end encrypted.

If someone forgets their password, `npm run reset-password their_username` prints a temporary one and signs them out everywhere.

## Put it online

The website runs on Vercel, the server on Render and the database on MongoDB Atlas. All three have a free plan. Set them up in this order: Atlas, Render, Vercel, then `CLIENT_ORIGIN` on Render.

`render.yaml` describes the server for Render (**New > Blueprint**). `client/vercel.json` holds the build settings and security headers for Vercel, where the **Root Directory** must be `client`.

| Where | Name | Value |
| --- | --- | --- |
| Render | `MONGODB_URI` | The address from Atlas, with your password in it. Secret. |
| Render | `CLIENT_ORIGIN` | The website, such as `https://your-site.vercel.app`. Only this website may use the server. Separate several with commas. |
| Render | `JWT_SECRET` | Render creates it. Secret. |
| Render | `CLIENT_IP_HEADER` | Set by `render.yaml`. Tells the sign-in limits where to find the visitor's address. Leave it out everywhere else. |
| Vercel | `VITE_API_URL` | The server, such as `https://novachat-api.onrender.com/api`. Not secret: it is part of the website. |

- After a change on Vercel, redeploy. The address is built into the website.
- The security policy in `client/vercel.json` lets the website connect only to `onrender.com`. If you give the server its own domain, change `connect-src` there.
- Once both services are connected to GitHub, every push to `main` goes live.
- The free Render server sleeps after 15 minutes without visitors and needs about a minute to wake up. The website says so while it waits.

To run a script against the online database, use a new PowerShell window. `Read-Host` keeps the password out of the PowerShell history:

```powershell
cd E:\NovaChat\server
$env:MONGODB_URI = Read-Host "Paste the Atlas address"
npm run import-sqlite
npm run make-admin your_username
```

Close that window afterwards. In it, every script and `npm run dev` would use the online database.

## Limits

| Action | Limit |
| --- | --- |
| Failed sign-ins | 10 per email and address, and 50 per address, every 15 minutes |
| New accounts | 20 per address every hour |
| Wrong current password | 10 per user every 15 minutes |
| Reports | 10 per user every hour |
| Chat requests | 30 per user every hour |
| Messages waiting for one person | 500 per chat |
| Messages | 10 per user every 10 seconds, up to 4000 characters each |

Going over an HTTP limit returns 429. The counters are kept in memory, so they reset when the server restarts.

## Verification

```powershell
cd E:\NovaChat\client
npm run build

cd E:\NovaChat\server
npm run selftest
```

The self-test uses its own temporary MongoDB, API server and Vite server, and never touches your data. It covers the start-up rules, accounts, search, chat requests, live messaging, ticks, deletion after delivery, waiting messages, declined and ended chats, bad input, access by other users, the limits above, profiles, reports, administrator rules, suspension, password changes, the SQLite import, and the production settings. It does not open a browser, so it does not test saving chats on the device.

## Current scope

Registration, login, persistent sessions, user search, chat requests, one-to-one conversations, chats saved on the device, live delivery, online presence, typing status, delivery/read checks, profiles, password change, a personal dashboard, reports, administration, and logout are connected to the backend. Password reset by email, file/image attachments, voice/video calls, and notification preferences are not implemented, so the interface does not show buttons for them.
