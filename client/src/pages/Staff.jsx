import { useEffect, useState } from "react";
import {
  getMe,
  getTickets,
  login,
  logout,
  replyToTicket,
  setTicketStatus,
} from "../lib/api.js";

const STATUS_STYLES = {
  urgent:
    "bg-red-100 text-red-700 border-red-200 dark:bg-red-950 dark:text-red-300 dark:border-red-800",
  "needs human":
    "bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-800",
  resolved:
    "bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-800",
};

const STATUS_ORDER = ["needs human", "urgent", "resolved"];

function LoginForm({ onLoggedIn }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(event) {
    event.preventDefault();
    if (busy || !username.trim() || !password) return;
    setBusy(true);
    setError("");
    try {
      const data = await login(username.trim(), password);
      setPassword("");
      onLoggedIn(data.username);
    } catch (err) {
      if (err.status === 401) {
        setError("Wrong username or password.");
      } else if (err.status === 429) {
        setError("Too many attempts. Please wait 15 minutes and try again.");
      } else {
        setError("Could not sign in. Is the backend running?");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex w-full min-w-0 max-w-full flex-col gap-4">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold sm:text-2xl">Staff Login</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Staff access only. Patient tickets are private.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="flex w-full max-w-md flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
      >
        <label className="flex flex-col gap-1 text-sm text-slate-700 dark:text-slate-300">
          Username
          <input
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            autoComplete="username"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-teal-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm text-slate-700 dark:text-slate-300">
          Password
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-teal-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </label>
        {error ? (
          <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
        ) : null}
        <button
          type="submit"
          disabled={busy || !username.trim() || !password}
          className="min-h-[44px] rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {busy ? "Signing in..." : "Sign in"}
        </button>
      </form>
    </section>
  );
}

export default function Staff() {
  const [auth, setAuth] = useState("checking");
  const [username, setUsername] = useState("");
  const [tickets, setTickets] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [busy, setBusy] = useState({});
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);

  async function loadTickets() {
    try {
      const data = await getTickets();
      setTickets(data.tickets ?? []);
      setError("");
    } catch (err) {
      if (err.status === 401) {
        setAuth("out");
      } else {
        setError("Could not load tickets. Is the backend running?");
      }
    } finally {
      setLoaded(true);
    }
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await getMe();
        if (cancelled) return;
        setUsername(data.username);
        setAuth("in");
      } catch {
        if (!cancelled) setAuth("out");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (auth !== "in") return undefined;
    loadTickets();
    const timer = setInterval(loadTickets, 4000);
    return () => clearInterval(timer);
  }, [auth]);

  function handleLoggedIn(name) {
    setUsername(name);
    setAuth("in");
  }

  async function handleLogout() {
    try {
      await logout();
    } catch {
      // clearing local state is still safe
    }
    setAuth("out");
    setTickets([]);
    setDrafts({});
  }

  async function handleReply(ticketId) {
    const message = (drafts[ticketId] ?? "").trim();
    if (!message) return;

    setBusy((current) => ({ ...current, [ticketId]: true }));
    try {
      await replyToTicket(ticketId, message);
      setDrafts((current) => ({ ...current, [ticketId]: "" }));
      await loadTickets();
    } catch (err) {
      if (err.status === 401) {
        setAuth("out");
      } else {
        setError("Could not send the reply. Please try again.");
      }
    } finally {
      setBusy((current) => ({ ...current, [ticketId]: false }));
    }
  }

  async function handleStatus(ticketId, status) {
    setBusy((current) => ({ ...current, [ticketId]: true }));
    try {
      await setTicketStatus(ticketId, status);
      await loadTickets();
    } catch (err) {
      if (err.status === 401) {
        setAuth("out");
      } else {
        setError("Could not update the ticket status.");
      }
    } finally {
      setBusy((current) => ({ ...current, [ticketId]: false }));
    }
  }

  if (auth === "checking") {
    return (
      <p className="text-sm text-slate-600 dark:text-slate-400">
        Checking staff session...
      </p>
    );
  }

  if (auth === "out") {
    return <LoginForm onLoggedIn={handleLoggedIn} />;
  }

  return (
    <section className="flex w-full min-w-0 max-w-full flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold sm:text-2xl">Staff Dashboard</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Signed in as {username}. Reply to a patient and the message appears
            in their chat.
          </p>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:border-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-slate-600"
        >
          Log out
        </button>
      </div>

      {error ? <p className="text-sm text-red-600 dark:text-red-400">{error}</p> : null}

      {loaded && tickets.length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
          No tickets yet. Ask the patient chat something not in the clinic file.
        </p>
      ) : null}

      <div className="flex w-full min-w-0 flex-col gap-4">
        {tickets.map((ticket) => (
          <article
            key={ticket.id}
            className="flex w-full min-w-0 max-w-full flex-col gap-3 overflow-hidden rounded-xl border border-slate-200 bg-white p-3 sm:p-4 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <span className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                  Ticket #{ticket.id}
                </span>
                <span
                  className={`rounded-full border px-2 py-0.5 text-xs font-medium ${STATUS_STYLES[ticket.status] ?? "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700"}`}
                >
                  {ticket.status}
                </span>
              </div>
              <span className="shrink-0 text-xs text-slate-500 dark:text-slate-400">
                {ticket.created_at} UTC
              </span>
            </div>

            <p className="min-w-0 whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-sm text-slate-800 dark:text-slate-100">
              <span className="font-medium text-slate-500 dark:text-slate-400">
                Patient:{" "}
              </span>
              {ticket.question}
            </p>

            <p className="max-w-full truncate text-xs text-slate-500 dark:text-slate-400">
              Session: {ticket.session_id}
            </p>

            {ticket.staffReplies.length > 0 ? (
              <div className="flex flex-col gap-1 rounded-lg bg-amber-50 p-3 dark:bg-amber-950/50">
                {ticket.staffReplies.map((reply) => (
                  <p
                    key={reply.id}
                    className="whitespace-pre-wrap break-words text-sm text-slate-800 dark:text-amber-50"
                  >
                    <span className="font-medium text-amber-700 dark:text-amber-400">
                      You replied:{" "}
                    </span>
                    {reply.content}
                  </p>
                ))}
              </div>
            ) : null}

            <div className="flex w-full min-w-0 flex-col gap-2">
              <textarea
                value={drafts[ticket.id] ?? ""}
                onChange={(event) =>
                  setDrafts((current) => ({
                    ...current,
                    [ticket.id]: event.target.value,
                  }))
                }
                rows={2}
                placeholder="Type a reply to the patient..."
                className="w-full min-w-0 resize-y rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-teal-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleReply(ticket.id)}
                  disabled={busy[ticket.id] || !(drafts[ticket.id] ?? "").trim()}
                  className="min-h-[44px] rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
                >
                  {busy[ticket.id] ? "Sending..." : "Send reply"}
                </button>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Set status:
                </span>
                {STATUS_ORDER.map((status) => (
                  <button
                    key={status}
                    type="button"
                    onClick={() => handleStatus(ticket.id, status)}
                    disabled={busy[ticket.id] || ticket.status === status}
                    className={`min-h-[40px] rounded-lg border px-2 py-1 text-xs font-medium disabled:opacity-40 ${
                      ticket.status === status
                        ? STATUS_STYLES[status]
                        : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-slate-600"
                    }`}
                  >
                    {status}
                  </button>
                ))}
              </div>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
