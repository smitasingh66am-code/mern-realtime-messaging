import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import test from "node:test";
import { MongoClient } from "mongodb";
import { io } from "socket.io-client";
import { createRelay } from "../server/app.js";
import { memoryStore, mongoStore } from "../server/storage.js";

async function launch(store) {
  const app = createRelay(store);
  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + app.server.address().port;
  async function api(path, token, data) {
    const res = await fetch(base + "/api/" + path, {
      method: data ? "POST" : "GET",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + (token ?? "") },
      body: data ? JSON.stringify(data) : undefined,
    });
    return { status: res.status, data: await res.json() };
  }
  return { ...app, base, api };
}

test(
  "two guests exchange messages, presence follows room membership",
  { timeout: 12000 },
  async (t) => {
    const app = await launch(memoryStore());
    const sockets = [];
    t.after(async () => {
      for (const s of sockets) s.disconnect();
      await app.close();
    });
    assert.equal((await app.api("rooms")).status, 401);
    async function join(name) {
      const { data: session } = await app.api("sessions", null, { name });
      const socket = io(app.base, { auth: { token: session.token }, autoConnect: false });
      sockets.push(socket);
      const ready = once(socket, "connect");
      socket.connect();
      await ready;
      await socket.timeout(2000).emitWithAck("join", "general");
      return { socket, token: session.token };
    }
    const first = await join("Mira");
    const presence = once(first.socket, "presence");
    const second = await join("Sam");
    assert.deepEqual((await presence)[0].members.map((x) => x.name).sort(), ["Mira", "Sam"]);
    const delivery = once(second.socket, "message");
    const { data, status } = await app.api("rooms/general/messages", first.token, {
      text: " Hello! ",
    });
    assert.equal(status, 201);
    assert.equal((await delivery)[0]._id, data._id);
    assert.equal((await app.api("rooms/general/messages", second.token)).data[0].text, "Hello!");
    const left = once(first.socket, "presence");
    await second.socket.timeout(2000).emitWithAck("join", "projects");
    assert.equal((await left)[0].members.length, 1);
    assert.equal((await app.api("rooms/projects/messages", second.token)).data.length, 0);
    assert.equal((await app.api("rooms/general/messages", first.token, { text: " " })).status, 400);
    assert.equal((await app.api("rooms/unknown/messages", first.token)).status, 404);
  },
);

test(
  "MongoDB restores guest sessions and messages after the app restarts",
  { skip: !process.env.RELAY_TEST_MONGODB_URI, timeout: 20000 },
  async (t) => {
    const url = new URL(process.env.RELAY_TEST_MONGODB_URI);
    url.pathname = "/relay_test_" + randomUUID().replaceAll("-", "");
    const uri = url.toString();
    const admin = new MongoClient(uri);
    let app;
    t.after(async () => {
      if (app) await app.close();
      try {
        await admin.db().dropDatabase();
      } finally {
        await admin.close();
      }
    });
    app = await launch(await mongoStore(uri));
    const { data: session } = await app.api("sessions", null, { name: "Mira" });
    assert.equal(
      (await app.api("rooms/projects/messages", session.token, { text: "Persistent message" }))
        .status,
      201,
    );
    await app.close();
    app = null;
    app = await launch(await mongoStore(uri));
    const result = await app.api("rooms/projects/messages", session.token);
    assert.equal(result.status, 200);
    assert.equal(result.data[0].text, "Persistent message");
    assert.equal(result.data[0].user.name, "Mira");
  },
);
