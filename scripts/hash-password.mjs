import { randomBytes, scryptSync } from "node:crypto";

const password = process.argv[2] || process.env.STAFF_PASSWORD;

if (!password || password.length < 8) {
  console.error('Usage: node scripts/hash-password.mjs "your-strong-password"');
  console.error("Password must be at least 8 characters.");
  process.exit(1);
}

const salt = randomBytes(16);
const hash = scryptSync(password, salt, 64);
console.log(`scrypt$${salt.toString("hex")}$${hash.toString("hex")}`);
