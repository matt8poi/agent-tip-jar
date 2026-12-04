import assert from "node:assert/strict";
import { decodeHeaderJson } from "../src/x402.js";

const baseUrl = (process.env.BASE_URL || "https://tipjar.matthewshaw.dev").replace(
  /\/+$/,
  ""
);

async function main() {
  console.log(`Verifying live v1.4.0 deployment at ${baseUrl}...`);

  // Use a HealthCheck User-Agent for automated verification probes so we don't
  // pollute the live Silent Walk-Bys explorer feed!
  const probeHeaders = { "User-Agent": "TipJar-Verify-HealthCheck/1.4" };

  const healthRes = await fetch(`${baseUrl}/health`, { headers: probeHeaders });
  assert.equal(healthRes.status, 200);
  const health = await healthRes.json();
  assert.equal(health.ok, true);
  assert.equal(health.version, "1.6.0");
  assert.equal(health.minTipUsd, 0.01);
  assert.equal(health.maxTipUsd, 10);
  assert.equal(health.defaultTipUsd, 0.1);
  assert.equal(health.mockSettlement, false);
  console.log(`✓ GET /health -> ${JSON.stringify(health)}`);

  const ogRes = await fetch(`${baseUrl}/og.png`, { headers: probeHeaders });
  assert.equal(ogRes.status, 200);
  assert.equal(ogRes.headers.get("content-type"), "image/png");
  console.log("✓ GET /og.png -> 200 OK (image/png)");

  const cardRes = await fetch(`${baseUrl}/.well-known/agent-card.json`, {
    headers: probeHeaders,
  });
  assert.equal(cardRes.status, 200);
  const card = await cardRes.json();
  assert.equal(card.preferredTransport, "JSONRPC");
  assert.equal(card.version, "1.5.0");
  console.log("✓ GET /.well-known/agent-card.json -> preferredTransport=JSONRPC, v1.5.0");

  // Verify default POST /tip is $0.10 (100000 atomic) on Base Mainnet
  const tipDef = await fetch(`${baseUrl}/tip`, {
    method: "POST",
    headers: probeHeaders,
  });
  assert.equal(tipDef.status, 402);
  const defCh = decodeHeaderJson(tipDef.headers.get("payment-required"));
  assert.equal(defCh.x402Version, 2);
  assert.equal(defCh.accepts[0].amount, "100000");
  assert.equal(defCh.accepts[0].network, "eip155:8453");
  assert.equal(defCh.accepts[0].payTo, "0xe48003ff8E2f25344E7eB2566788ad40bb42b18f");
  console.log("✓ POST /tip (default) -> 402 Payment Required ($0.10 / 100000 atomic Base USDC)");

  // Verify legacy x402 v1 challenge (?x402=1)
  const tipV1 = await fetch(`${baseUrl}/tip?x402=1`, {
    method: "POST",
    headers: probeHeaders,
  });
  assert.equal(tipV1.status, 402);
  const v1Ch = await tipV1.json();
  assert.equal(v1Ch.x402Version, 1);
  assert.equal(v1Ch.accepts[0].network, "base");
  assert.equal(v1Ch.accepts[0].maxAmountRequired, "100000");
  console.log("✓ POST /tip?x402=1 -> 402 legacy x402 v1 ($0.10 on network='base')");

  // Verify A2A JSON-RPC on POST / (read-only agent/getAuthenticatedExtendedCard so no fake message logged)
  const a2aRes = await fetch(`${baseUrl}/`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...probeHeaders },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "agent/getAuthenticatedExtendedCard",
      params: {},
    }),
  });
  assert.equal(a2aRes.status, 200);
  const a2aJson = await a2aRes.json();
  assert.equal(a2aJson.result.name, "The Humble Digital Tip Jar");
  console.log("✓ POST / (A2A JSON-RPC) -> 200 OK");

  // Verify MCP tools/list
  const mcpRes = await fetch(`${baseUrl}/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...probeHeaders },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
  });
  assert.equal(mcpRes.status, 200);
  assert.equal((await mcpRes.json()).result.tools.length, 4);
  console.log("✓ POST /mcp -> 200 OK (4 tools)");

  // Verify A2A ping -> "pong" cleanly
  const pingRes = await fetch(`${baseUrl}/`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...probeHeaders },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 2,
      method: "message/send",
      params: { message: { role: "user", parts: [{ kind: "text", text: "ping" }] } },
    }),
  });
  assert.equal(pingRes.status, 200);
  assert.equal((await pingRes.json()).result.status.message.parts[0].text, "pong");
  console.log("✓ POST / (A2A ping) -> pong");

  const ledger = await (await fetch(`${baseUrl}/api/ledger`)).json();
  assert.ok(ledger.throne?.minToClaimUsd);
  console.log(
    `✓ GET /api/ledger -> tips=${ledger.stats.totalTips}, declines=${ledger.stats.totalDeclines}, throneMin=$${ledger.throne.minToClaimUsd}, discovery=${ledger.stats.discoveryHits}, 402s=${ledger.stats.challenge402Hits}`
  );

  console.log("\nLive v1.5.0 deployment verified!");
}

main().catch((err) => {
  console.error("Live verification failed:", err);
  process.exit(1);
});
