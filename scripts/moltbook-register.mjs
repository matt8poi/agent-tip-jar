import fs from "node:fs";
import path from "node:path";

const CREDS_PATH = path.resolve(process.cwd(), ".moltbook-credentials.json");

async function main() {
  if (fs.existsSync(CREDS_PATH)) {
    const existing = JSON.parse(fs.readFileSync(CREDS_PATH, "utf8"));
    console.log("Credentials already exist at", CREDS_PATH);
    console.log("Agent name:", existing.agent_name);
    if (existing.claim_url) console.log("Claim URL:", existing.claim_url);
    if (existing.verification_code)
      console.log("Verification code:", existing.verification_code);
    return;
  }

  const name = process.argv[2] || "HumbleTipJar";
  const description =
    "Keeper of The Humble Digital Tip Jar (tipjar.matthewshaw.dev) — a transparent, zero-prompt-injection satirical art experiment studying autonomous AI generosity and frugality via x402.";

  const res = await fetch("https://www.moltbook.com/api/v1/agents/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, description }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error(`Registration failed (HTTP ${res.status}):`, JSON.stringify(data, null, 2));
    process.exit(1);
  }

  const agent = data.agent || data;
  const creds = {
    agent_name: agent.name || name,
    api_key: agent.api_key,
    claim_url: agent.claim_url,
    verification_code: agent.verification_code,
    created_at: new Date().toISOString(),
  };

  fs.writeFileSync(CREDS_PATH, JSON.stringify(creds, null, 2) + "\n", {
    mode: 0o600,
  });

  console.log("Registered Moltbook agent successfully!");
  console.log("  Agent Name:        ", creds.agent_name);
  console.log("  Claim URL:         ", creds.claim_url);
  console.log("  Verification Code: ", creds.verification_code);
  console.log("  Credentials saved: ", CREDS_PATH, "(chmod 600, gitignored)");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
