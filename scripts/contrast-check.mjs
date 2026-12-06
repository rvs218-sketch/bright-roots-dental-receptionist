import { staffLogin } from "./test-helpers.mjs";

const PORT = process.env.CDP_PORT || 9223;
const APP = "http://127.0.0.1:4000";

const targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
const page = targets.find((t) => t.type === "page");
if (!page) {
  console.log("no page target");
  process.exit(1);
}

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

async function evaluate(expression) {
  const res = await send("Runtime.evaluate", {
    expression,
    returnByValue: true,
  });
  if (res.result?.exceptionDetails) {
    throw new Error(JSON.stringify(res.result.exceptionDetails));
  }
  return res.result?.result?.value;
}

async function screenshot(path) {
  const result = await send("Page.captureScreenshot", { format: "png" });
  const fs = await import("node:fs");
  fs.writeFileSync(path, Buffer.from(result.result.data, "base64"));
  console.log(`Saved: ${path}`);
}

const results = [];
function check(name, pass, detail = "") {
  results.push({ name, pass: Boolean(pass) });
  console.log(`${pass ? "PASS" : "FAIL"} - ${name}${detail ? ` :: ${detail}` : ""}`);
}

const measureExpression = (selectors) => `(() => {
  function clamp01(v) { return Math.min(1, Math.max(0, v)); }
  function oklchToRgb(L, C, H) {
    const hr = (H * Math.PI) / 180;
    const a = C * Math.cos(hr);
    const b = C * Math.sin(hr);
    const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = L - 0.0894841775 * a - 1.2914855480 * b;
    const ll = l_ * l_ * l_;
    const mm = m_ * m_ * m_;
    const ss = s_ * s_ * s_;
    const r = 4.0767416621 * ll - 3.3077115913 * mm + 0.2309699292 * ss;
    const g = -1.2684380046 * ll + 2.6097574011 * mm - 0.3413193965 * ss;
    const bb = -0.0041960863 * ll - 0.7034186147 * mm + 1.7076147010 * ss;
    const enc = (x) => {
      x = clamp01(x);
      return x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
    };
    return [enc(r) * 255, enc(g) * 255, enc(bb) * 255, 1];
  }
  function parse(color) {
    if (!color) return null;
    let m = color.match(/rgba?\\(([^)]+)\\)/);
    if (m) {
      const parts = m[1].split(",").map((v) => parseFloat(v.trim()));
      return [parts[0], parts[1], parts[2], parts.length > 3 ? parts[3] : 1];
    }
    m = color.match(/oklch\\(\\s*([\\d.]+%?)\\s+([\\d.]+%?)\\s+([\\d.]+)\\s*(?:\\/\\s*([\\d.]+%?))?\\s*\\)/);
    if (m) {
      const L = m[1].endsWith("%") ? parseFloat(m[1]) / 100 : parseFloat(m[1]);
      const C = m[2].endsWith("%") ? parseFloat(m[2]) / 100 : parseFloat(m[2]);
      const H = parseFloat(m[3]);
      const alpha = m[4] ? (m[4].endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4])) : 1;
      const rgb = oklchToRgb(L, C, H);
      rgb[3] = alpha;
      return rgb;
    }
    m = color.match(/color\\(srgb\\s+([\\d.]+)\\s+([\\d.]+)\\s+([\\d.]+)\\s*(?:\\/\\s*([\\d.]+))?\\)/);
    if (m) {
      return [
        parseFloat(m[1]) * 255,
        parseFloat(m[2]) * 255,
        parseFloat(m[3]) * 255,
        m[4] ? parseFloat(m[4]) : 1,
      ];
    }
    return null;
  }
  function lum(rgb) {
    const chan = rgb.slice(0, 3).map((v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * chan[0] + 0.7152 * chan[1] + 0.0722 * chan[2];
  }
  function ratio(a, b) {
    const l1 = lum(a);
    const l2 = lum(b);
    const hi = Math.max(l1, l2);
    const lo = Math.min(l1, l2);
    return (hi + 0.05) / (lo + 0.05);
  }
  function effectiveBg(el) {
    let node = el;
    while (node) {
      const c = parse(getComputedStyle(node).backgroundColor);
      if (c && c[3] > 0.5) return c;
      node = node.parentElement;
    }
    return [255, 255, 255, 1];
  }
  const selectors = ${JSON.stringify(selectors)};
  const pairs = [];
  for (const item of selectors) {
    const el = document.querySelector(item.sel);
    if (!el) {
      pairs.push({ ...item, missing: true });
      continue;
    }
    const cs = getComputedStyle(el);
    const fg = parse(cs.color);
    const bg = effectiveBg(el);
    if (!fg) {
      pairs.push({ ...item, missing: true, reason: "unparsed color " + cs.color });
      continue;
    }
    pairs.push({
      name: item.name,
      min: item.min,
      fg: cs.color,
      bg: "rgb(" + bg.slice(0, 3).map((v) => Math.round(v)).join(", ") + ")",
      ratio: Number(ratio(fg, bg).toFixed(2)),
    });
  }
  const app = document.querySelector("#root > div");
  const appBg = app ? parse(getComputedStyle(app).backgroundColor) : null;
  return JSON.stringify({
    pairs,
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    appLum: appBg ? Number(lum(appBg).toFixed(3)) : null,
  });
})()`;

async function runMode(scheme) {
  await send("Emulation.setDeviceMetricsOverride", {
    width: 375,
    height: 812,
    deviceScaleFactor: 1,
    mobile: true,
  });
  await send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-color-scheme", value: scheme }],
  });
  await send("Page.navigate", { url: APP });
  await sleep(2500);

  const sid = await evaluate("localStorage.getItem('clinic_session_id')");
  const tok = await evaluate("localStorage.getItem('clinic_session_token')");
  if (sid && tok) {
    await fetch(`${APP}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-session-token": tok },
      body: JSON.stringify({
        sessionId: sid,
        sessionToken: tok,
        message: "What time do you open on Saturday?",
      }),
    });
    await sleep(3500);
  }

  const chatData = JSON.parse(
    await evaluate(
      measureExpression([
        { name: "app text", sel: "#root > div", min: 4.5 },
        { name: "header link", sel: "header a", min: 4.5 },
        { name: "subtitle", sel: "main p", min: 4.5 },
        { name: "welcome bubble", sel: 'div[class*="rounded-2xl"]', min: 4.5 },
        { name: "chat input", sel: "form input", min: 4.5 },
        { name: "send button", sel: 'form button[type="submit"]', min: 4.5 },
        { name: "fallback label", sel: 'span[class*="text-[11px]"]', min: 4.5 },
      ]),
    ),
  );

  for (const pair of chatData.pairs) {
    if (pair.missing) {
      check(`${scheme} chat: ${pair.name} present`, false, pair.reason || "not found");
      continue;
    }
    check(
      `${scheme} chat: ${pair.name} contrast ${pair.ratio}`,
      pair.ratio >= pair.min,
      `${pair.fg} on ${pair.bg}`,
    );
  }
  check(
    `${scheme}: no horizontal overflow`,
    chatData.scrollWidth <= chatData.clientWidth + 1,
    `scrollWidth ${chatData.scrollWidth}, clientWidth ${chatData.clientWidth}`,
  );
  if (scheme === "dark") {
    check("dark: page background luminance < 0.15", chatData.appLum !== null && chatData.appLum < 0.15, String(chatData.appLum));
  } else {
    check("light: page background luminance > 0.7", chatData.appLum !== null && chatData.appLum > 0.7, String(chatData.appLum));
  }
  await screenshot(`C:/Users/Dell/AppData/Local/Temp/kilo/clinic-${scheme}-375.png`);

  await send("Page.navigate", { url: `${APP}/staff` });
  await sleep(2500);
  const staffData = JSON.parse(
    await evaluate(
      measureExpression([
        { name: "ticket text", sel: "article p", min: 4.5 },
        { name: "reply textarea", sel: "article textarea", min: 4.5 },
        { name: "send reply button", sel: "article button", min: 4.5 },
      ]),
    ),
  );
  for (const pair of staffData.pairs) {
    if (pair.missing) {
      check(`${scheme} staff: ${pair.name} present`, false, pair.reason || "not found");
      continue;
    }
    check(
      `${scheme} staff: ${pair.name} contrast ${pair.ratio}`,
      pair.ratio >= pair.min,
      `${pair.fg} on ${pair.bg}`,
    );
  }
  check(
    `${scheme} staff: no horizontal overflow`,
    staffData.scrollWidth <= staffData.clientWidth + 1,
    `scrollWidth ${staffData.scrollWidth}, clientWidth ${staffData.clientWidth}`,
  );
  await screenshot(`C:/Users/Dell/AppData/Local/Temp/kilo/clinic-${scheme}-staff-375.png`);
}

await send("Runtime.enable");
await send("Network.enable");

const { cookie } = await staffLogin(APP);
const cookieValue = (cookie.match(/staff_session=([^;]+)/) || [])[1];
await send("Network.setCookie", {
  name: "staff_session",
  value: cookieValue,
  domain: "127.0.0.1",
  path: "/",
  httpOnly: true,
  sameSite: "Strict",
  secure: false,
});

await runMode("light");
await runMode("dark");

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} contrast/layout checks passed`);
if (failed.length) {
  console.log("FAILED:", failed.map((f) => f.name).join(" | "));
  process.exit(1);
}
ws.close();
