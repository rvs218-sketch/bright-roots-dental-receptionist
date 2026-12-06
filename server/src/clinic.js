import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const clinicPath = join(__dirname, "..", "data", "clinic.json");

export const clinic = JSON.parse(readFileSync(clinicPath, "utf8"));
