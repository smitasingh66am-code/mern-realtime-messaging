import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import express from "express";
import { ObjectId } from "mongodb";
import { Server } from "socket.io";

const rooms = [
  { id: "general", title: "General", description: "The shared conversation" },
  { id: "projects", title: "Projects", description: "Work in progress" },
  { id: "off-topic", title: "Off topic", description: "Beyond the workday" },
];
const hash = (token) => createHash("sha256").update(token).digest("hex");
const clean = (value, max) =>
  typeof value === "string" && value.trim().length > 0 && value.trim().length <= max;

export function createRelay(store) {
  const app = express();
  const server = createServer(app);
  const io = new Server(server);
  const presence = new Map();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "16kb" }));

  async function authenticate(token) {
    if (typeof token !== "string" || !/^[0-9a-f]{64}$/.test(token)) return null;
    const session = await store.session(hash(token));
    return session && session.expires > new Date() ? session : null;
  }
  app.post("/api/sessions", async (req, res) => {
    const name = req.body?.name;
    if (!clean(name, 32))
      return res.status(400).json({ error: "Choose a name between 1 and 32 characters." });
    const token = randomBytes(32).toString("hex");
    const user = { id: randomUUID(), name: name.trim() };
    const expires = new Date(Date.now() + 7 * 86400000);
    await store.saveSession({ _id: hash(token), user, expires });
    res.set("Cache-Control", "no-store").status(201).json({ token, user });
  });
  app.use("/api", async (req, res, next) => {
    const session = await authenticate(req.get("Authorization")?.replace(/^Bearer /, ""));
    if (!session) return res.status(401).json({ error: "Your session has ended. Join again." });
    req.user = session.user;
    next();
  });
  app.get("/api/rooms", (req, res) => res.json(rooms));
  app.param("room", (req, res, next, id) =>
    rooms.some((room) => room.id === id)
      ? next()
      : res.status(404).json({ error: "Room not found." }),
  );
  app.get("/api/rooms/:room/messages", async (req, res) =>
    res.json(await store.history(req.params.room)),
  );
  app.post("/api/rooms/:room/messages", async (req, res) => {
    if (!clean(req.body?.text, 2000))
      return res.status(400).json({ error: "Write a message of 1–2000 characters." });
    const message = {
      _id: new ObjectId().toHexString(),
      room: req.params.room,
      user: req.user,
      text: req.body.text.trim(),
      time: new Date().toISOString(),
    };
    await store.append(message);
    io.to(message.room).emit("message", message);
    res.status(201).json(message);
  });
  app.use(express.static(fileURLToPath(new URL("../dist/", import.meta.url))));
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const status = err.status ?? 500;
    if (status >= 500) console.error(err.message);
    res
      .status(status)
      .json({
        error: status < 500 ? "Invalid request." : "The server could not finish the request.",
      });
  });

  io.use(async (socket, next) => {
    try {
      const session = await authenticate(socket.handshake.auth.token);
      if (!session) return next(new Error("Session expired"));
      socket.data.session = session;
      next();
    } catch {
      next(new Error("Session unavailable"));
    }
  });
  function broadcast(room) {
    if (!room) return;
    const members = new Map();
    for (const entry of presence.values())
      if (entry.room === room) members.set(entry.user.id, entry.user);
    io.to(room).emit("presence", { room, members: [...members.values()] });
  }
  io.on("connection", (socket) => {
    const { user, expires } = socket.data.session;
    const expiry = setTimeout(() => socket.disconnect(true), Math.max(1, expires - Date.now()));
    socket.on("join", (room, ack) => {
      if (typeof ack !== "function") return;
      if (!rooms.some((item) => item.id === room)) return ack({ error: "Unknown room" });
      const previous = presence.get(socket.id)?.room;
      if (previous) socket.leave(previous);
      socket.join(room);
      presence.set(socket.id, { room, user });
      if (previous !== room) broadcast(previous);
      broadcast(room);
      ack({ ok: true });
    });
    socket.on("disconnect", () => {
      clearTimeout(expiry);
      const room = presence.get(socket.id)?.room;
      presence.delete(socket.id);
      broadcast(room);
    });
  });
  return {
    server,
    close: async () => {
      await new Promise((resolve) => io.close(resolve));
      await store.close();
    },
  };
}
