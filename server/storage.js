import { MongoClient } from "mongodb";

export function memoryStore() {
  const sessions = new Map();
  const rooms = new Map();
  return {
    async saveSession(session) {
      for (const [key, value] of sessions) if (value.expires <= new Date()) sessions.delete(key);
      sessions.set(session._id, session);
    },
    async session(key) {
      return sessions.get(key);
    },
    async append(message) {
      const list = rooms.get(message.room) ?? [];
      list.push(message);
      rooms.set(message.room, list.slice(-100));
    },
    async history(room) {
      return rooms.get(room) ?? [];
    },
    async close() {},
  };
}

export async function mongoStore(uri) {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
  try {
    await client.connect();
    const db = client.db();
    const sessions = db.collection("sessions");
    const messages = db.collection("messages");
    await sessions.createIndex({ expires: 1 }, { expireAfterSeconds: 0 });
    await messages.createIndex({ room: 1, _id: -1 });
    return {
      saveSession: (session) => sessions.insertOne(session),
      session: (key) => sessions.findOne({ _id: key }),
      append: (message) => messages.insertOne({ ...message }),
      async history(room) {
        const docs = await messages.find({ room }).sort({ _id: -1 }).limit(100).toArray();
        return docs.reverse();
      },
      close: () => client.close(),
    };
  } catch (err) {
    await client.close();
    throw err;
  }
}
