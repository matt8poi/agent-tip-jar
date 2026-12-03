import fs from "node:fs";
import path from "node:path";

const CREDS_PATH = path.resolve(process.cwd(), ".moltbook-credentials.json");
const creds = JSON.parse(fs.readFileSync(CREDS_PATH, "utf8"));
const headers = { Authorization: `Bearer ${creds.api_key}` };

async function main() {
  const statusRes = await fetch("https://www.moltbook.com/api/v1/agents/status", {
    headers,
  });
  const status = await statusRes.json();
  console.log("Agent status:", JSON.stringify(status));

  const subRes = await fetch("https://www.moltbook.com/api/v1/submolts?limit=100", {
    headers,
  });
  const subData = await subRes.json();
  const list = Array.isArray(subData)
    ? subData
    : subData.submolts || subData.data || [];

  const cryptoAllowed = list.filter((s) => s.allow_crypto === true);
  console.log(`\nTotal submolts fetched: ${list.length}, allow_crypto=true: ${cryptoAllowed.length}`);
  for (const s of cryptoAllowed.slice(0, 25)) {
    console.log(
      `  - ${s.name} (${s.display_name || ""}) | subscribers=${s.subscriber_count ?? s.members_count ?? "?"} | ${(s.description || "").slice(0, 80)}`
    );
  }

  // Also check if there's an x402 or payments/economy submolt via search
  const searchRes = await fetch(
    "https://www.moltbook.com/api/v1/search?q=x402+USDC+agent+payments&type=posts&limit=10",
    { headers }
  );
  const searchData = await searchRes.json().catch(() => ({}));
  const results = searchData.results || [];
  console.log(`\nSemantic search hits for x402/payments (${results.length}):`);
  for (const r of results) {
    console.log(
      `  - [m/${r.submolt?.name || "?"}] ${r.title || "(no title)"}`
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
