import { useEffect, useRef, useState } from "react";
import { getMessages, sendChat } from "../lib/api.js";

const ID_KEY = "clinic_session_id";
const TOKEN_KEY = "clinic_session_token";

function randomToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function newSession() {
  return { id: crypto.randomUUID(), token: randomToken() };
}

function getSession() {
  let id = localStorage.getItem(ID_KEY);
  let token = localStorage.getItem(TOKEN_KEY);
  if (!id || !token) {
    const session = newSession();
    id = session.id;
    token = session.token;
    localStorage.setItem(ID_KEY, id);
    localStorage.setItem(TOKEN_KEY, token);
  }
  return { id, token };
}

function bubbleClass(role) {
  if (role === "patient") {
    return "ml-auto max-w-[85%] break-words [overflow-wrap:anywhere] rounded-2xl rounded-br-sm bg-teal-700 px-3 py-2 text-sm text-white sm:px-4";
  }
  if (role === "staff") {
    return "mr-auto max-w-[85%] break-words [overflow-wrap:anywhere] rounded-2xl rounded-bl-sm border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-slate-800 sm:px-4 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-50";
  }
  return "mr-auto max-w-[85%] break-words [overflow-wrap:anywhere] rounded-2xl rounded-bl-sm bg-slate-100 px-3 py-2 text-sm text-slate-800 sm:px-4 dark:bg-slate-800 dark:text-slate-100";
}

export default function PatientChat() {
  const session = useRef(getSession());
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const bottomRef = useRef(null);

  function rotateSession() {
    session.current = newSession();
    localStorage.setItem(ID_KEY, session.current.id);
    localStorage.setItem(TOKEN_KEY, session.current.token);
    setMessages([]);
    setError("");
  }

  async function loadMessages() {
    const { id, token } = session.current;
    try {
      let data;
      try {
        data = await getMessages(id, token);
      } catch (err) {
        if (err.status === 401 || err.status === 403) {
          rotateSession();
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 600));
        data = await getMessages(id, token);
      }
      setMessages(data.messages ?? []);
      setError("");
    } catch (err) {
      if (err.status === 401 || err.status === 403) {
        rotateSession();
        return;
      }
      setError("Could not reach the clinic server. Is the backend running?");
    }
  }

  useEffect(() => {
    loadMessages();
    const timer = setInterval(loadMessages, 3000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [messages.length]);

  async function handleSubmit(event) {
    event.preventDefault();
    const text = input.trim();
    if (!text || sending) return;

    setError("");
    setSending(true);
    setInput("");
    setMessages((current) => [
      ...current,
      { id: `temp-${Date.now()}`, role: "patient", content: text },
    ]);

    try {
      await sendChat(session.current.id, session.current.token, text);
      await loadMessages();
    } catch (err) {
      if (err.status === 401 || err.status === 403) {
        rotateSession();
      } else {
        setError("Could not send your message. Please try again.");
      }
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="flex w-full min-w-0 max-w-full flex-col gap-4">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold sm:text-2xl">Patient Chat</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Ask about timings, doctors, prices, insurance or location.
        </p>
      </div>

      <div className="flex h-[52dvh] min-h-64 w-full min-w-0 max-w-full flex-col gap-3 overflow-y-auto overflow-x-hidden rounded-xl border border-slate-200 bg-white p-3 sm:p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="mr-auto max-w-[85%] break-words [overflow-wrap:anywhere] rounded-2xl rounded-bl-sm bg-slate-100 px-3 py-2 text-sm text-slate-800 sm:px-4 dark:bg-slate-800 dark:text-slate-100">
          Welcome to our dental clinic. How can we help you today?
        </div>

        {messages.map((message) => (
          <div key={message.id} className="flex min-w-0 flex-col">
            <div className={bubbleClass(message.role)}>
              {message.role === "staff" ? (
                <span className="mb-1 block text-xs font-semibold text-amber-700 dark:text-amber-400">
                  Staff reply
                </span>
              ) : null}
              {message.content}
            </div>
            {message.source === "clinic-file" ? (
              <span className="mr-auto mt-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Answered from the clinic file.
              </span>
            ) : null}
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      {error ? <p className="text-sm text-red-600 dark:text-red-400">{error}</p> : null}

      <form
        onSubmit={handleSubmit}
        className="flex w-full max-w-full items-stretch gap-2"
      >
        <input
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder="Type your question..."
          className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-teal-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
        />
        <button
          type="submit"
          disabled={sending || !input.trim()}
          className="min-h-[44px] shrink-0 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {sending ? "Sending..." : "Send"}
        </button>
      </form>
    </section>
  );
}
