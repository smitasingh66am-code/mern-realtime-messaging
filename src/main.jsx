import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { io } from "socket.io-client";
import "./style.css";

function Brand() {
  return (
    <div className="brand">
      <i aria-hidden="true">≋</i> Relay
    </div>
  );
}
function avatar(name) {
  return name
    .trim()
    .split(/\s+/)
    .map((x) => Array.from(x)[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}
function merge(old, incoming) {
  const byId = new Map(old.map((m) => [m._id, m]));
  for (const m of incoming) byId.set(m._id, m);
  return [...byId.values()].sort((a, b) => a._id.localeCompare(b._id)).slice(-100);
}

async function api(path, token, data, signal) {
  const res = await fetch("/api/" + path, {
    method: data ? "POST" : "GET",
    signal,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: data ? JSON.stringify(data) : undefined,
  });
  const result = await res.json();
  if (!res.ok) throw Object.assign(new Error(result.error), { status: res.status });
  return result;
}

function Entrance({ enter }) {
  const [name, setName] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      enter(await api("sessions", null, { name }));
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }
  return (
    <main className="entrance">
      <div className="entry-card">
        <Brand />
        <h1>
          Join the workspace<span>.</span>
        </h1>
        <p>Choose the name people will see in your conversations.</p>
        <form onSubmit={submit}>
          <label htmlFor="name">Display name</label>
          <input
            id="name"
            autoFocus
            autoComplete="nickname"
            maxLength="32"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Your name"
            required
          />
          <button disabled={busy || !name.trim()}>{busy ? "Joining…" : "Enter workspace →"}</button>
        </form>
        {error && <p role="alert">{error}</p>}
      </div>
    </main>
  );
}

function Workspace({ session, leave }) {
  const { token, user } = session;
  const [rooms, setRooms] = useState([]),
    [room, setRoom] = useState("general");
  const [items, setItems] = useState([]),
    [members, setMembers] = useState([]);
  const [draft, setDraft] = useState(""),
    [online, setOnline] = useState(false);
  const [error, setError] = useState(""),
    [sending, setSending] = useState(false);
  const bottom = useRef(null),
    currentRoom = useRef(room);
  currentRoom.current = room;
  useEffect(() => {
    const controller = new AbortController();
    api("rooms", token, undefined, controller.signal)
      .then(setRooms)
      .catch((e) => {
        if (e.status === 401) leave();
        else if (e.name !== "AbortError") setError(e.message);
      });
    return () => controller.abort();
  }, [token]);
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setItems([]);
    setMembers([]);
    setOnline(false);
    setDraft("");
    setError("");
    const socket = io({ auth: { token }, autoConnect: false });
    socket.on("message", (msg) => {
      if (active && msg.room === room) setItems((last) => merge(last, [msg]));
    });
    socket.on("presence", (evt) => {
      if (active && evt.room === room) setMembers(evt.members);
    });
    socket.on("disconnect", () => {
      if (active) {
        setOnline(false);
        setMembers([]);
      }
    });
    socket.on("connect_error", (err) => {
      if (!active) return;
      if (err.message === "Session expired") leave();
      else setError("Connection interrupted. Reconnecting…");
    });
    socket.on("connect", () => {
      socket.emit("join", room, async (ack) => {
        if (!active) return;
        if (ack.error) {
          setError(ack.error);
          return;
        }
        setOnline(true);
        setError("");
        try {
          const history = await api(
            "rooms/" + room + "/messages",
            token,
            undefined,
            controller.signal,
          );
          if (active) setItems((last) => merge(last, history));
        } catch (e) {
          if (active) setError(e.message);
        }
      });
    });
    socket.connect();
    return () => {
      active = false;
      controller.abort();
      socket.disconnect();
    };
  }, [room, token]);
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "nearest" });
  }, [items]);
  async function send(e) {
    e.preventDefault();
    if (!draft.trim() || sending || !online) return;
    const sent = draft;
    setSending(true);
    setError("");
    try {
      const message = await api("rooms/" + room + "/messages", token, { text: sent });
      if (currentRoom.current === room) {
        setItems((last) => merge(last, [message]));
        setDraft((now) => (now === sent ? "" : now));
      }
    } catch (e) {
      if (e.status === 401) leave();
      else setError(e.message);
    } finally {
      setSending(false);
    }
  }
  const selected = rooms.find((r) => r.id === room);
  return (
    <main className="workspace">
      <aside>
        <Brand />
        <div className="nav-label">Channels</div>
        <nav aria-label="Channels">
          {rooms.map((r) => (
            <button
              key={r.id}
              aria-current={room === r.id ? "page" : undefined}
              onClick={() => setRoom(r.id)}
            >
              <span>#</span> {r.title}
            </button>
          ))}
        </nav>
        <section className="profile">
          <b className="avatar">{avatar(user.name)}</b>
          <div>
            {user.name}
            <button onClick={leave}>Leave workspace</button>
          </div>
        </section>
      </aside>
      <section className="chat">
        <header>
          <div>
            <h1>
              <span>#</span> {selected?.title ?? "General"}
            </h1>
            <p>{selected?.description}</p>
          </div>
          <span className={online ? "status live" : "status"}>
            {online ? "Connected" : "Connecting…"}
          </span>
        </header>
        <div className="people" aria-live="polite">
          <strong>Here now</strong> {members.map((m) => m.name).join(", ") || "—"}
        </div>
        <div className="messages" role="log" aria-label="Conversation">
          {items.length === 0 && online && (
            <div className="empty">
              <span>#</span>
              <h2>Start the conversation</h2>
              <p>Send the first message in this channel.</p>
            </div>
          )}
          {items.map((m) => (
            <article key={m._id}>
              <b className={"avatar color" + (m.user.id.charCodeAt(0) % 3)}>
                {avatar(m.user.name)}
              </b>
              <div>
                <strong>{m.user.name}</strong>{" "}
                <time dateTime={m.time}>
                  {new Date(m.time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                </time>
                <p>{m.text}</p>
              </div>
            </article>
          ))}
          <div ref={bottom} />
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <form className="composer" onSubmit={send}>
          <input
            aria-label="Message"
            placeholder={"Message #" + room}
            maxLength="2000"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <button disabled={!online || sending || !draft.trim()}>Send ↑</button>
        </form>
      </section>
    </main>
  );
}

function App() {
  const [session, setSession] = useState(() => {
    try {
      return JSON.parse(sessionStorage.getItem("relay-session"));
    } catch {
      return null;
    }
  });
  function enter(value) {
    sessionStorage.setItem("relay-session", JSON.stringify(value));
    setSession(value);
  }
  function leave() {
    sessionStorage.removeItem("relay-session");
    setSession(null);
  }
  return session?.user && session?.token ? (
    <Workspace session={session} leave={leave} />
  ) : (
    <Entrance enter={enter} />
  );
}
createRoot(document.querySelector("#root")).render(<App />);
