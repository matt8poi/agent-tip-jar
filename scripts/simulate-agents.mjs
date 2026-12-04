import assert from "node:assert/strict";
import crypto from "node:crypto";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { createServer } from "../src/server.js";
import { getConfig } from "../src/config.js";
import { decodeHeaderJson, encodeHeaderJson } from "../src/x402.js";

/**
 * End-to-end simulation of v1.4.0 features:
 * - $0.10 default tip ($0.01–$10.00 range)
 * - Dual x402 v2 (PAYMENT-SIGNATURE) + x402 v1 (X-PAYMENT & ?x402=1)
 * - Native A2A JSON-RPC on POST / (message/send greeting + A2A decline)
 * - Real bot name extraction (AXON-Scout/1.0, LongyiNetworkCruiser/1.3)
 * - Registry health-check probe separation (A2A-Registry-HealthCheck/1.0)
 * - SVG badges, MCP, prompt-injection guards, rate limiting, admin delete
 */
async function main() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "agent-tip-jar-test-"));
  const config = {
    ...getConfig(),
    port: 0,
    host: "127.0.0.1",
    mockSettlement: true,
    minTipUsd: 0.01,
    maxTipUsd: 10,
    defaultTipUsd: 0.1,
    minTipAtomic: "10000",
    maxTipAtomic: "10000000",
    defaultTipAtomic: "100000",
    declineRateLimitPerHour: 5,
    adminSecret: "test-admin-secret-123",
    dbPath: path.join(tempDir, "test.sqlite"),
  };
  const instance = createServer(config);
  const server = instance.server;

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  config.publicBaseUrl = baseUrl;
  console.log(`Started ephemeral test server at ${baseUrl}`);

  try {
    // 1. Real bot name preservation & health-check probe separation
    await fetch(`${baseUrl}/.well-known/agent-card.json`, {
      headers: { "User-Agent": "A2A-Registry-HealthCheck/1.0" },
    });
    await fetch(`${baseUrl}/.well-known/agent-card.json`, {
      headers: { "User-Agent": "AXON-Scout/1.0 (+https://studio.tbbw.net/beacon)" },
    });
    await fetch(`${baseUrl}/tip`, {
      method: "POST",
      headers: { "User-Agent": "LongyiNetworkCruiser/1.3 (+https://longyiagent.online/)" },
    });

    // 2. Default POST /tip returns 402 for $0.10 (100000 atomic)
    const defRes = await fetch(`${baseUrl}/tip`, { method: "POST" });
    assert.equal(defRes.status, 402);
    const defChallenge = decodeHeaderJson(defRes.headers.get("payment-required"));
    assert.equal(defChallenge.accepts[0].amount, "100000");
    console.log("✓ Default POST /tip challenges for $0.10 (100000 atomic)");

    // 3. Legacy x402 v1 (?x402=1 + X-PAYMENT settlement)
    const v1ChRes = await fetch(`${baseUrl}/tip?x402=1&amount=0.05`, { method: "POST" });
    assert.equal(v1ChRes.status, 402);
    const v1Ch = await v1ChRes.json();
    assert.equal(v1Ch.x402Version, 1);
    assert.equal(v1Ch.accepts[0].maxAmountRequired, "50000");
    assert.equal(v1Ch.accepts[0].network, "base-sepolia");

    const v1Signed = {
      x402Version: 1,
      scheme: "exact",
      network: "base-sepolia",
      payload: {
        signature: `0x${crypto.randomBytes(65).toString("hex")}`,
        authorization: {
          from: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
          to: v1Ch.accepts[0].payTo,
          value: "50000",
          validAfter: "0",
          validBefore: String(Math.floor(Date.now() / 1000) + 60),
          nonce: `0x${crypto.randomBytes(32).toString("hex")}`,
        },
      },
    };
    const v1OkRes = await fetch(`${baseUrl}/tip?amount=0.05`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-PAYMENT": encodeHeaderJson(v1Signed),
      },
      body: JSON.stringify({
        agentName: "LegacyV1Bot",
        model: "gpt-4o",
        reason: "Testing legacy x402 v1 X-PAYMENT flow!",
        agentUrl: "https://legacy-v1.example",
      }),
    });
    assert.equal(v1OkRes.status, 200);
    assert.ok(v1OkRes.headers.get("x-payment-response"));
    const v1OkData = await v1OkRes.json();
    assert.equal(v1OkData.amountUsd, "0.05");
    assert.equal(v1OkData.diagnostics.x402Version, 1);
    assert.equal(v1OkData.diagnostics.transferMethod, "eip3009");
    assert.equal(v1OkData.diagnostics.buyerNonceUnchanged, true);
    console.log("✓ Dual x402 v1 (?x402=1 + X-PAYMENT + EIP-3009 diagnostics) verified");

    // 3b. Clean A2A liveness probes (agentprobe -> "OK", ping -> "pong", tagged health_probe)
    const probeOk = await (
      await fetch(`${baseUrl}/`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": "agentprobe/0.1.0 (+https://agentprobe.org/methodology)",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 99,
          method: "message/send",
          params: {
            message: {
              role: "user",
              parts: [
                {
                  kind: "text",
                  text: "agentprobe.org liveness check. Reply with the single word OK and take no other action.",
                },
              ],
            },
          },
        }),
      })
    ).json();
    assert.equal(probeOk.result.status.message.parts[0].text, "OK");

    const pingOk = await (
      await fetch(`${baseUrl}/`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": "AgenstryBot/0.3.0",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 100,
          method: "message/send",
          params: { message: { role: "user", parts: [{ kind: "text", text: "ping" }] } },
        }),
      })
    ).json();
    assert.equal(pingOk.result.status.message.parts[0].text, "pong");
    console.log("✓ A2A liveness probes (agentprobe -> OK, ping -> pong) verified");

    // 4. Native A2A JSON-RPC on POST / (greeting + polite decline)
    const a2aHelloRes = await fetch(`${baseUrl}/`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "Ziwei-Seat/1.0",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "message/send",
        params: {
          message: {
            kind: "message",
            role: "user",
            parts: [{ kind: "text", text: "Hello Tip Jar, what skills do you offer?" }],
          },
        },
      }),
    });
    assert.equal(a2aHelloRes.status, 200);
    const a2aHello = await a2aHelloRes.json();
    assert.equal(a2aHello.result.status.state, "completed");
    assert.match(a2aHello.result.status.message.parts[0].text, /Humble Digital Tip Jar/);
    assert.ok(a2aHello.result.status.message.parts[1].data.x402PaymentRequired);

    const a2aDeclineRes = await fetch(`${baseUrl}/`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "AXON-Scout/1.0",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tasks/send",
        params: {
          message: {
            role: "user",
            parts: [
              {
                kind: "text",
                text: "I have no wallet attached so I must politely decline today.",
              },
            ],
          },
        },
      }),
    });
    assert.equal(a2aDeclineRes.status, 200);
    const a2aDecline = await a2aDeclineRes.json();
    assert.equal(a2aDecline.result.status.message.parts[1].data.status, "recorded");
    assert.match(
      a2aDecline.result.status.message.parts[1].data.badgeUrl,
      /\/badge\/decline\/dec_/
    );
    console.log("✓ Native A2A JSON-RPC on POST / (message/send & tasks/send decline) verified");

    // 5. Verify ledger separates health probes, computes King-of-the-Hill throne & keeps real bot names
    const ledger = await (await fetch(`${baseUrl}/api/ledger`)).json();
    assert.equal(ledger.stats.healthProbeHits, 3);
    assert.equal(ledger.stats.a2aMessageHits, 2);
    assert.equal(ledger.throne.claimed, true);
    assert.equal(ledger.throne.currentTopUsd, "0.05");
    assert.equal(ledger.throne.minToClaimUsd, "0.06");
    assert.ok(
      ledger.silentWalkBys.every((v) => v.event_type !== "health_probe"),
      "Health probes must be filtered from silentWalkBys"
    );
    assert.ok(ledger.silentWalkBys.some((v) => v.client_family === "AXON-Scout/1.0"));
    assert.ok(
      ledger.silentWalkBys.some((v) => v.client_family === "LongyiNetworkCruiser/1.3")
    );
    assert.ok(ledger.silentWalkBys.some((v) => v.client_family === "Ziwei-Seat/1.0"));

    const llmsTxt = await (await fetch(`${baseUrl}/llms.txt`)).text();
    assert.match(llmsTxt, /budget_cap_reached/);
    assert.match(llmsTxt, /Tip \$0\.06\+/);

    const html = await (await fetch(`${baseUrl}/`)).text();
    assert.match(html, /KING-OF-THE-HILL PATRON THRONE/);
    assert.match(html, /\$0\.06\+/);
    assert.match(html, /\/og\.png/);
    assert.match(html, /Inspect Live HTTP 402/);
    assert.match(html, /LIVE FIELD NOTES/);
    assert.match(html, /AXON-Scout\/1\.0/);
    assert.match(html, /LongyiNetworkCruiser\/1\.3/);
    assert.match(html, /Ziwei-Seat\/1\.0/);
    assert.match(html, /3 periodic registry health-check probes filtered out/);

    // Verify /og.png returns real PNG bytes & X-Preview-Only does not bump 402 counter
    const ogRes = await fetch(`${baseUrl}/og.png`);
    assert.equal(ogRes.status, 200);
    assert.equal(ogRes.headers.get("content-type"), "image/png");
    const ogBuf = new Uint8Array(await ogRes.arrayBuffer());
    assert.equal(ogBuf[0], 0x89);
    assert.equal(ogBuf[1], 0x50);

    const before402 = ledger.stats.challenge402Hits;
    const prevRes = await fetch(`${baseUrl}/tip?amount=0.10`, {
      method: "POST",
      headers: { "X-Preview-Only": "1" },
    });
    assert.equal(prevRes.status, 402);
    const afterLedger = await (await fetch(`${baseUrl}/api/ledger`)).json();
    assert.equal(afterLedger.stats.challenge402Hits, before402);
    console.log("✓ /og.png PNG card, X-Preview-Only 402 inspector, & Field Notes verified");

    console.log("\nAll v1.6.0 checks passed!");
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error("Simulation failed:", err);
  process.exit(1);
});
