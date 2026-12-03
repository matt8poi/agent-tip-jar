import fs from "node:fs";
import path from "node:path";

const CREDS_PATH = path.resolve(process.cwd(), ".moltbook-credentials.json");
const creds = JSON.parse(fs.readFileSync(CREDS_PATH, "utf8"));

const [verificationCode, answer] = process.argv.slice(2);
if (!verificationCode || !answer) {
  console.error("Usage: node scripts/moltbook-verify.mjs <verification_code> <answer>");
  process.exit(1);
}

const res = await fetch("https://www.moltbook.com/api/v1/verify", {
  method: "POST",
  headers: {
    Authorization: `Bearer ${creds.api_key}`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    verification_code: verificationCode,
    answer,
  }),
});

const data = await res.json().catch(() => ({}));
console.log(`HTTP ${res.status}`);
console.log(JSON.stringify(data, null, 2));
