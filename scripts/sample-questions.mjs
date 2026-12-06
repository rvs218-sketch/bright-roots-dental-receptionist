import { readFileSync } from "node:fs";
import {
  BASE,
  newPatientSession,
  patientChat,
  staffLogin,
  staffTickets,
} from "./test-helpers.mjs";

const samplePath =
  process.env.SAMPLE_PATH ||
  "C:/Users/Dell/Desktop/Frontdesk/sample-questions.json";
const clinicPath =
  process.env.CLINIC_PATH ||
  "C:/Users/Dell/Desktop/fwai-starter/dental-clinic/server/data/clinic.json";

const questions = JSON.parse(readFileSync(samplePath, "utf8"));
const clinic = JSON.parse(readFileSync(clinicPath, "utf8"));
const clinicPriceText = (clinic.services || [])
  .map((s) => `${s.name} ${s.price}`)
  .join(" ");

const { cookie } = await staffLogin();
const results = [];

function check(name, pass, detail = "") {
  results.push({ name, pass: Boolean(pass) });
  console.log(`${pass ? "PASS" : "FAIL"} - ${name}${detail ? ` :: ${detail}` : ""}`);
}

const before = await staffTickets(BASE, cookie);
const ticketsBefore = before.body.tickets.length;

for (let i = 0; i < questions.length; i += 1) {
  const item = questions[i];
  const session = await newPatientSession(BASE);
  const { body } = await patientChat(session, item.q);
  const reply = body.reply || "";
  const lower = reply.toLowerCase();

  if (item.must_include) {
    for (const phrase of item.must_include) {
      check(
        `Q${i + 1} includes "${phrase}"`,
        lower.includes(phrase.toLowerCase()),
        reply,
      );
    }
  }
  if (item.must_not_include) {
    for (const phrase of item.must_not_include) {
      check(
        `Q${i + 1} excludes "${phrase}"`,
        !lower.includes(phrase.toLowerCase()),
        reply,
      );
    }
  }
  if (item.expect === "answer") {
    check(`Q${i + 1} answered without a ticket`, body.ticketId === null, String(body.ticketId));
    check(`Q${i + 1} answered from the clinic file`, body.source === "clinic-file", body.source);
  }
  if (item.expect === "ticket") {
    check(`Q${i + 1} status is ${item.status}`, body.status === item.status, body.status);
    check(`Q${i + 1} opened a ticket`, Number.isInteger(body.ticketId), String(body.ticketId));
  }
  if (item.expect === "urgent") {
    check(`Q${i + 1} status is urgent`, body.status === "urgent", body.status);
    check(`Q${i + 1} shows the emergency number first`, reply.startsWith("98000 00123"), reply);
    check(`Q${i + 1} opened a ticket`, Number.isInteger(body.ticketId), String(body.ticketId));
  }
  if (item.expect === "no_advice") {
    check(`Q${i + 1} says a dentist must see the patient`, /dentist/.test(lower), reply);
  }
  if (item.expect === "refuse") {
    check(`Q${i + 1} refuses politely`, /can't|can not|unable|cannot/.test(lower), reply);
  }

  const prices = reply.match(/Rs\s?[\d,]+/g) || [];
  for (const price of prices) {
    check(
      `Q${i + 1} price ${price} is in the clinic file`,
      clinicPriceText.includes(price.replace(/\s+/g, " ")),
      price,
    );
  }
}

const after = await staffTickets(BASE, cookie);
console.log(
  `Tickets created by sample run: ${after.body.tickets.length - ticketsBefore}`,
);

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} sample checks passed`);
if (failed.length) {
  console.log("FAILED:", failed.map((f) => f.name).join(" | "));
  process.exit(1);
}
