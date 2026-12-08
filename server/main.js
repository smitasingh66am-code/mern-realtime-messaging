import { createRelay } from "./app.js";
import { memoryStore, mongoStore } from "./storage.js";

const demo = process.argv.includes("--demo");
try {
  const store = demo
    ? memoryStore()
    : await mongoStore(process.env.MONGODB_URI ?? "mongodb://127.0.0.1:27017/relay");
  const relay = createRelay(store);
  const port = Number(process.env.PORT ?? 3000);
  relay.server.listen(port, "127.0.0.1", () =>
    console.log(
      `Relay is listening at http://127.0.0.1:${relay.server.address().port} (${demo ? "in-memory demo" : "MongoDB"})`,
    ),
  );
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => relay.close());
} catch (err) {
  console.error("Could not start Relay:", err.message);
  process.exitCode = 1;
}
