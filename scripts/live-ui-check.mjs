import { staffLogin } from "./test-helpers.mjs";

const PORT = 9223;
const APP = "https://bright-roots-dental-nu.vercel.app";

const targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
const page = targets.find((t) => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.addEventListener("open", resolve);
  ws.addEventListener("error", reject);
});

let nextId = 1;
const pending = new Map();
ws.addEventListener("message", (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
});
function send(method, params = {}) {
  const id = nextId++;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve) => pending.set(id, resolve));
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function evaluate(expression, awaitPromise = false) {
  const res = await send("Runtime.evaluate", { expression, awaitPromise, returnByValue: true });
  if (res.result?.exceptionDetails) throw new Error(JSON.stringify(res.result.exceptionDetails));
  return res.result?.result?.value;
}

const results = [];
function check(name, pass, detail = "") {
  results.push({ name, pass: Boolean(pass) });
  console.log(`${pass ? "PASS" : "FAIL"} - ${name}${detail ? ` :: ${detail}` : ""}`);
}

await send("Runtime.enable");
await send("Network.enable");
await send("Network.clearBrowserCookies");

const { cookie } = await staffLogin(APP);
const cookieValue = (cookie.match(/staff_session=([^;]+)/) || [])[1];
await send("Network.setCookie", {
  name: "staff_session",
  value: cookieValue,
  domain: "bright-roots-dental-nu.vercel.app",
  path: "/",
  httpOnly: true,
  sameSite: "Strict",
  secure: true,
});

await send("Emulation.setDeviceMetricsOverride", {
  width: 375,
  height: 812,
  deviceScaleFactor: 1,
  mobile: true,
});
await send("Page.navigate", { url: APP });
await sleep(3000);
await evaluate(
  `localStorage.setItem('clinic_session_id', 'liveui-${Date.now()}'); localStorage.removeItem('clinic_session_token'); location.reload();`,
);
await sleep(3000);

async function sendViaUI(text) {
  return evaluate(
    `(async () => {
      const input = document.querySelector('form input');
      if (!input) return 'NO_INPUT';
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(input, ${JSON.stringify(text)});
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(r => setTimeout(r, 80));
      document.querySelector('form button[type="submit"]').click();
      await new Promise(r => setTimeout(r, 2500));
      return document.body.innerText;
    })()`,
    true,
  );
}

const sat = await sendViaUI("What time do you open on Saturday?");
check("Live UI shows Saturday answer", /9:00 am to 8:00 pm/.test(sat || ""), (sat || "").slice(-120));
check("Live UI shows clinic-file label", /Answered from the clinic file\./.test(sat || ""), "");

const inv = await sendViaUI("Do you do Invisalign?");
check("Live UI shows not-sure reply", /not sure/i.test(inv || ""), (inv || "").slice(-120));

const layout = JSON.parse(
  await evaluate(`JSON.stringify({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth
  })`),
);
check("Live 375: no horizontal overflow", layout.scrollWidth <= layout.clientWidth + 1, JSON.stringify(layout));

await send("Page.captureScreenshot", { format: "png" }).then(async (r) => {
  const fs = await import("node:fs");
  fs.writeFileSync(
    "C:/Users/Dell/AppData/Local/Temp/kilo/clinic-live-chat-375.png",
    Buffer.from(r.result.data, "base64"),
  );
  console.log("Saved live chat screenshot");
});

await send("Page.navigate", { url: `${APP}/staff` });
await sleep(3000);
const staff = await evaluate("document.body.innerText");
check("Live staff dashboard visible", /Staff Dashboard/.test(staff || ""), (staff || "").slice(0, 80));
check("Live staff dashboard lists tickets", /Ticket #/.test(staff || ""), "");
await send("Page.captureScreenshot", { format: "png" }).then(async (r) => {
  const fs = await import("node:fs");
  fs.writeFileSync(
    "C:/Users/Dell/AppData/Local/Temp/kilo/clinic-live-staff-375.png",
    Buffer.from(r.result.data, "base64"),
  );
  console.log("Saved live staff screenshot");
});

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} live UI checks passed`);
if (failed.length) {
  console.log("FAILED:", failed.map((f) => f.name).join(" | "));
  process.exit(1);
}
ws.close();
