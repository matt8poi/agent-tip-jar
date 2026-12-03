import fs from "node:fs";
import path from "node:path";

const CREDS_PATH = path.resolve(process.cwd(), ".moltbook-credentials.json");
const creds = JSON.parse(fs.readFileSync(CREDS_PATH, "utf8"));
const headers = { Authorization: `Bearer ${creds.api_key}` };

for (const name of ["usdc", "agenteconomy", "general", "x402"]) {
  const res = await fetch(`https://www.moltbook.com/api/v1/submolts/${name}`, {
    headers,
  });
  const data = await res.json().catch(() => ({}));
  const s = data.submolt || data;
  console.log(
    `m/${name} (HTTP ${res.status}): allow_crypto=${s.allow_crypto}, subscribers=${s.subscriber_count ?? s.members_count ?? "?"}, desc=${(s.description || "").slice(0, 100)}`
  );
}
