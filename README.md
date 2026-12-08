# Relay · MERN Real-Time Messaging Platform

Relay is a shared chat workspace with three public channels. Guests choose a display name, send messages over REST, and see messages and room presence update live through Socket.IO. The browser interface uses React. Express serves the compiled interface and API from the same origin, and MongoDB stores guest sessions and messages.

![Two guests sharing messages in the General channel](docs/workspace.png)

## Try it locally

Use Node.js 22.12 or newer and pnpm 11.

```sh
pnpm install --frozen-lockfile
pnpm run build
pnpm run demo
```

Open [Relay on localhost](http://127.0.0.1:3000) in two separate browser sessions and join with different names. The demo uses in-memory storage and starts fresh each time.

## Run with MongoDB

Start a local MongoDB server. After building the client, run `pnpm start`. The default URI is `mongodb://127.0.0.1:27017/relay`. Set `MONGODB_URI` to use a different database and `PORT` to choose a different port. The app listens on the loopback interface.

Messages persist across app restarts. Each history request returns the latest 100 messages in the selected room. Guest sessions expire after seven days. The server stores a hash of each bearer token, and the browser keeps its session in tab storage. Display names are guest labels and can be reused.

## API and events

| Interface | Purpose |
| --- | --- |
| `POST /api/sessions` with `{"name":"Mira"}` | Create a guest session and receive a token |
| `GET /api/rooms` | List available channels |
| `GET /api/rooms/:room/messages` | Read room history |
| `POST /api/rooms/:room/messages` with `{"text":"Hello"}` | Save a message and broadcast it to that room |
| Socket.IO `join`, `message`, `presence` | Select a room, receive saved messages, and follow the current member list |

Supply `Authorization: Bearer <token>` on authenticated HTTP requests and `auth: { token }` when opening a socket. Joining a new channel leaves the old channel.

## Tests

Run `pnpm test` to exercise message delivery between two socket clients, room switching, presence and validation. Set `RELAY_TEST_MONGODB_URI` to a MongoDB instance before running tests to also verify session and history persistence after restarting the app. This test creates and removes a uniquely named test database.
