export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function request(url, options = {}) {
  const res = await fetch(url, {
    credentials: "same-origin",
    ...options,
  });

  if (!res.ok) {
    let detail = "";
    try {
      const body = await res.json();
      detail = body?.error ? `: ${body.error}` : "";
    } catch {
      // ignore body parse errors
    }
    throw new ApiError(`Request failed with status ${res.status}${detail}`, res.status);
  }

  return res.json();
}

function tokenHeader(token) {
  return token ? { "x-session-token": token } : {};
}

export function sendChat(sessionId, token, message) {
  return request("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...tokenHeader(token) },
    body: JSON.stringify({ sessionId, sessionToken: token, message }),
  });
}

export function getMessages(sessionId, token) {
  return request(`/api/conversations/${encodeURIComponent(sessionId)}/messages`, {
    headers: tokenHeader(token),
  });
}

export function getTickets() {
  return request("/api/tickets");
}

export function replyToTicket(ticketId, message) {
  return request(`/api/tickets/${ticketId}/reply`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message }),
  });
}

export function setTicketStatus(ticketId, status) {
  return request(`/api/tickets/${ticketId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status }),
  });
}

export function login(username, password) {
  return request("/api/staff/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
}

export function logout() {
  return request("/api/staff/logout", { method: "POST" });
}

export function getMe() {
  return request("/api/staff/me");
}
