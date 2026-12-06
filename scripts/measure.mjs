const targets = await (await fetch("http://127.0.0.1:9222/json")).json();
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

await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", {
  width: 375,
  height: 812,
  deviceScaleFactor: 1,
  mobile: true,
});

await new Promise((r) => setTimeout(r, 1000));

const expression = `(() => {
  const vw = window.innerWidth;
  const out = {
    innerWidth: vw,
    docScrollWidth: document.documentElement.scrollWidth,
    bodyScrollWidth: document.body.scrollWidth,
    offenders: []
  };
  for (const el of document.querySelectorAll("*")) {
    const r = el.getBoundingClientRect();
    if (r.right > vw + 1 || r.left < -1) {
      out.offenders.push({
        tag: el.tagName,
        cls: (el.className && el.className.toString().slice(0, 90)) || "",
        left: Math.round(r.left),
        right: Math.round(r.right),
        width: Math.round(r.width)
      });
    }
  }
  return JSON.stringify(out);
})()`;

const result = await send("Runtime.evaluate", {
  expression,
  returnByValue: true,
});
console.log(result.result?.result?.value ?? JSON.stringify(result));

// Take a screenshot via CDP while mobile emulation is active!
const screenshotResult = await send("Page.captureScreenshot", { format: "png" });
if (screenshotResult.result?.data) {
  const fs = await import("node:fs");
  fs.writeFileSync("C:/Users/Dell/AppData/Local/Temp/kilo/clinic-chat-375-emulated.png", Buffer.from(screenshotResult.result.data, "base64"));
  console.log("Wrote C:/Users/Dell/AppData/Local/Temp/kilo/clinic-chat-375-emulated.png");
}

ws.close();
