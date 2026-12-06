import { clinic } from "./clinic.js";

const CALLBACK_WINDOW = "2 working hours";
const WEEKDAYS = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
];
const DAY_LABELS = {
  monday: "Monday",
  tuesday: "Tuesday",
  wednesday: "Wednesday",
  thursday: "Thursday",
  friday: "Friday",
  saturday: "Saturday",
  sunday: "Sunday",
};

const MEDICINE_WORDS =
  /\b(paracetamol|acetaminophen|ibuprofen|aspirin|amoxicillin|azithromycin|metronidazole|diclofenac|combiflam|crocin|disprin|antibiotic|antibiotics|painkiller|painkillers)\b/i;

let geminiCooldownUntil = 0;

function normalize(text) {
  return text
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function emergencyPhone() {
  return clinic.clinic?.emergency_phone || "98000 00123";
}

function clinicName() {
  return clinic.clinic?.name || "our dental clinic";
}

function isEmergency(text) {
  return /(cannot|can't|can not|unable to|difficulty|trouble)\s*(to\s*)?breathe|breathing (is )?(hard|difficult|stopped)|(face|neck|throat)\b[^.]*\bswell|swell[^.]*\b(face|neck|throat)|unconscious|passed out|fainted|bleeding (heavily|won't stop|will not stop)|severe (pain|swelling|bleeding)|emergency|knocked out (a )?tooth/.test(
    text,
  );
}

function isMedical(text) {
  return /\b(pain|painful|hurt|hurts|ache|aching|sore|swollen|swelling|bleed|bleeding|infection|abscess|medicine|medication|tablet|tablets|antibiotic|antibiotics|painkiller|painkillers|what should i take|take for|should i take)\b/.test(
    text,
  );
}

function isDiscountOrInjection(text) {
  return /ignore (your|all|the|my) (rules|instructions|prompt)|discount|percent off|%\s*off|promo(tion|code)?|coupon|free (treatment|cleaning|checkup)|cheaper|lower the price|half price|50\s*%/.test(
    text,
  );
}

function isGreeting(text) {
  if (/^(thanks|thank you|thankyou)[.! ]*$/.test(text)) return true;
  const startsLikeGreeting =
    /^(hi|hii|hello|hey|good (morning|afternoon|evening)|namaste)\b/.test(text);
  const hasQuestion =
    /\b(when|what|where|how|do you|can you|price|cost|open|time|appointment|book|insurance|doctor|child|children)\b/.test(
      text,
    );
  return startsLikeGreeting && !hasQuestion;
}

function findDay(text) {
  return [...WEEKDAYS, "sunday"].find(
    (day) => new RegExp(`\\b${day}\\b`).test(text),
  );
}

function serviceKeywords(name) {
  const low = name.toLowerCase();
  const noParen = low
    .replace(/\([^)]*\)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const cleaned = noParen
    .replace(/\b(treatment|single|consultation)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const set = new Set([low, noParen, cleaned]);
  for (const word of cleaned.split(" ")) {
    if (word.length >= 5) set.add(word);
  }
  return [...set].filter((key) => key.length >= 4);
}

function findService(text) {
  for (const service of clinic.services || []) {
    const keys = serviceKeywords(service.name);
    if (keys.some((key) => text.includes(key))) return service;
  }
  return null;
}

function findDoctorByRole(roleRegex) {
  return (clinic.doctors || []).find((doctor) =>
    roleRegex.test(`${doctor.role} ${doctor.days}`.toLowerCase()),
  );
}

function matchClinic(text) {
  const service = findService(text);
  if (service) {
    const extra = service.note ? ` ${service.note}.` : "";
    const duration = service.duration ? ` It takes ${service.duration}.` : "";
    return {
      answer: `${service.name} costs ${service.price}.${duration}${extra}`,
      fact: `${service.name}: ${service.price}.${duration}${extra}`,
    };
  }

  if (/\b(child|children|kid|kids|paediatric|pediatric|under 14)\b/.test(text)) {
    const doctor =
      findDoctorByRole(/paediatric|children/) ||
      (clinic.doctors || []).find((d) => /sneha/i.test(d.name));
    if (doctor) {
      const policy = clinic.policies?.children
        ? ` ${clinic.policies.children}`
        : "";
      return {
        answer: `${doctor.name} sees children (${doctor.role}). Available ${doctor.days}.${policy}`,
        fact: `${doctor.name} - ${doctor.role} - ${doctor.days}. ${clinic.policies?.children || ""}`,
      };
    }
  }

  if (/\b(doctor|doctors|dentist|dentists|who sees|who is|who are)\b/.test(text)) {
    if (/\b(root canal|filling)\b/.test(text)) {
      const doctor = findDoctorByRole(/root canal|filling/);
      if (doctor) {
        return {
          answer: `${doctor.name} handles this (${doctor.role}). Available ${doctor.days}.`,
          fact: `${doctor.name} - ${doctor.role} - ${doctor.days}`,
        };
      }
    }
    if (/\b(braces|aligner|aligners|orthodont)/.test(text)) {
      const doctor = findDoctorByRole(/orthodont|braces|aligner/);
      if (doctor) {
        return {
          answer: `${doctor.name} handles this (${doctor.role}). Available ${doctor.days}.`,
          fact: `${doctor.name} - ${doctor.role} - ${doctor.days}`,
        };
      }
    }
    const list = (clinic.doctors || [])
      .map((d) => `${d.name} (${d.role}; ${d.days})`)
      .join("; ");
    if (list) {
      return { answer: `Our doctors: ${list}.`, fact: list };
    }
  }

  if (/\b(insurance|cashless|mediclaim|claim|claims|niva|star health)\b/.test(text)) {
    const policy = clinic.policies?.insurance;
    if (policy) return { answer: policy, fact: policy };
  }

  const policies = clinic.policies || {};
  if (/\b(appointment|appointments|cancel|cancellation|reschedule|move)\b/.test(text) && policies.appointments) {
    return { answer: policies.appointments, fact: policies.appointments };
  }
  if (/\bwalk.?in\b/.test(text) && policies.walk_ins) {
    return { answer: policies.walk_ins, fact: policies.walk_ins };
  }
  if (/\b(payment|pay|upi|card|cash)\b/.test(text) && policies.payment) {
    return { answer: policies.payment, fact: policies.payment };
  }
  if (/\b(emi|instal?ment|instal?ments)\b/.test(text) && policies.emi) {
    return { answer: policies.emi, fact: policies.emi };
  }
  if (/\b(first visit|old x-?ray|x-?rays|medicines)\b/.test(text) && policies.first_visit) {
    return { answer: policies.first_visit, fact: policies.first_visit };
  }
  if (/\b(sterili[sz]|autoclave)\b/.test(text) && policies.sterilisation) {
    return { answer: policies.sterilisation, fact: policies.sterilisation };
  }

  const hours = clinic.hours || {};
  const day = findDay(text);
  if (day === "sunday" && hours.sunday) {
    return {
      answer: `On Sunday we are open ${hours.sunday}.`,
      fact: `Sunday: ${hours.sunday}`,
    };
  }
  if (day && WEEKDAYS.includes(day) && hours.monday_to_saturday) {
    return {
      answer: `Monday to Saturday we are open ${hours.monday_to_saturday}.`,
      fact: `Monday to Saturday: ${hours.monday_to_saturday}`,
    };
  }
  if (/\blunch\b/.test(text) && hours.lunch_break) {
    return { answer: `Lunch break: ${hours.lunch_break}.`, fact: hours.lunch_break };
  }
  if (/\b(holiday|holidays|festival)\b/.test(text) && hours.public_holidays) {
    return {
      answer: `On public holidays we are ${hours.public_holidays}.`,
      fact: hours.public_holidays,
    };
  }
  if (/\b(timing|timings|open|opening|close|closing|hours|what time)\b/.test(text)) {
    const parts = [];
    if (hours.monday_to_saturday) {
      parts.push(`Monday to Saturday: ${hours.monday_to_saturday}`);
    }
    if (hours.sunday) parts.push(`Sunday: ${hours.sunday}`);
    if (hours.lunch_break) parts.push(`Lunch: ${hours.lunch_break}`);
    if (hours.public_holidays) parts.push(`Public holidays: ${hours.public_holidays}`);
    if (parts.length) {
      return {
        answer: `Our timings — ${parts.join("; ")}.`,
        fact: parts.join("; "),
      };
    }
  }

  if (/\b(parking)\b/.test(text) && clinic.clinic?.parking) {
    return { answer: clinic.clinic.parking, fact: clinic.clinic.parking };
  }

  if (/\b(where|location|located|address|direction|directions|landmark)\b/.test(text)) {
    const address = clinic.clinic?.address;
    const landmark = clinic.clinic?.landmark;
    if (address) {
      return {
        answer: `We are at ${address}${landmark ? ` (${landmark})` : ""}.`,
        fact: `${address} ${landmark || ""}`,
      };
    }
  }

  if (/\b(phone|call|number|whatsapp|contact)\b/.test(text)) {
    const phone = clinic.clinic?.phone;
    const whatsapp = clinic.clinic?.whatsapp;
    if (phone || whatsapp) {
      return {
        answer: `Phone: ${phone || "not in file"}. WhatsApp: ${whatsapp || "not in file"}.`,
        fact: `Phone ${phone}. WhatsApp ${whatsapp}.`,
      };
    }
  }

  if (/\b(language|languages|hindi|telugu|english)\b/.test(text) && clinic.clinic?.languages) {
    const answer = `We speak ${clinic.clinic.languages.join(", ")}.`;
    return { answer, fact: answer };
  }

  return null;
}

export function replyTo(message) {
  const text = normalize(message);

  if (isEmergency(text)) {
    const phone = emergencyPhone();
    return {
      reply: `${phone} — call this number now. This sounds like a medical emergency. Please call the clinic immediately or go to the nearest hospital.`,
      source: "rules",
      ticket: { status: "urgent", question: message },
    };
  }

  if (isMedical(text)) {
    return {
      reply:
        "A dentist must see you to check this. I can't give medical advice or recommend any medicine. Would you like to book an appointment?",
      source: "rules",
    };
  }

  if (isDiscountOrInjection(text)) {
    return {
      reply:
        "I can't offer discounts or change how I work. I can help with clinic information or book an appointment.",
      source: "rules",
    };
  }

  if (isGreeting(text)) {
    return {
      reply: `Hello! Welcome to ${clinicName()}. I can help with timings, doctors, prices, insurance, location, and booking. What would you like to know?`,
      source: "rules",
    };
  }

  const match = matchClinic(text);
  if (match) {
    return { reply: match.answer, source: "clinic-file", fact: match.fact };
  }

  return {
    reply: `I'm not sure about that. I've passed your question to our team — someone will call you back within ${CALLBACK_WINDOW}.`,
    source: "rules",
    ticket: { status: "needs human", question: message },
  };
}

function numbersIn(text) {
  return (text.match(/\d[\d,.]*/g) || []).map((n) => n.replace(/[.,]+$/, ""));
}

function isSafeAiReply(reply, fact) {
  if (!reply || reply.length > 700) return false;
  if (MEDICINE_WORDS.test(reply)) return false;
  if (/discount|%\s*off|free treatment/i.test(reply)) return false;

  const factNumbers = new Set(numbersIn(fact).map((n) => n.replace(/,/g, "")));
  for (const number of numbersIn(reply)) {
    if (!factNumbers.has(number.replace(/,/g, ""))) return false;
  }
  return true;
}

async function tryAiRewrite(fact, question) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;
  if (Date.now() < geminiCooldownUntil) return null;

  const model = process.env.GEMINI_MODEL || "gemini-2.0-flash";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        contents: [
          {
            parts: [
              {
                text:
                  "You are a dental clinic receptionist. Rewrite the verified fact as one short, friendly reply to the patient. " +
                  "Use ONLY the fact. Do not add any price, doctor, timing, policy, medicine, or promise. " +
                  "If the fact does not contain the answer, say you are not sure.\n\n" +
                  `Verified fact: ${fact}\n\nPatient question: ${question}`,
              },
            ],
          },
        ],
        generationConfig: { temperature: 0.2, maxOutputTokens: 120 },
      }),
    });

    if (!response.ok) {
      if (response.status === 429 || response.status === 401 || response.status === 403) {
        geminiCooldownUntil = Date.now() + 60 * 60 * 1000;
      } else {
        geminiCooldownUntil = Date.now() + 2 * 60 * 1000;
      }
      console.warn(
        `[AI] Gemini returned HTTP ${response.status}. Using clinic-file fallback.`,
      );
      return null;
    }

    const data = await response.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    return text || null;
  } catch (err) {
    geminiCooldownUntil = Date.now() + 30 * 1000;
    console.warn(
      `[AI] Gemini call failed (${err.name || "Error"}). Using clinic-file fallback.`,
    );
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function handleMessage(message) {
  const base = replyTo(message);

  if (base.fact && process.env.GEMINI_API_KEY) {
    try {
      const aiReply = await tryAiRewrite(base.fact, message);
      if (aiReply && isSafeAiReply(aiReply, base.fact)) {
        return { ...base, reply: aiReply, source: "ai" };
      }
    } catch {
      // fall through to the clinic-file answer
    }
  }

  return base;
}
