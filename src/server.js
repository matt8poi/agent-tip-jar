import http from "node:http";
import { getConfig } from "./config.js";
import { Ledger } from "./ledger.js";
import { handleRequest } from "./handler.js";

async function nodeReqToWebRequest(req) {
  const origin = `http://${req.headers.host || "localhost"}`;
  const url = new URL(req.url || "/", origin);
  const method = (req.method || "GET").toUpperCase();

  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (Array.isArray(v)) {
      for (const item of v) headers.append(k, item);
    } else if (v !== undefined) {
      headers.set(k, v);
    }
  }

  let body;
  if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS") {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    body = Buffer.concat(chunks);
  }

  return new Request(url.toString(), { method, headers, body });
}

export function createServer(config = getConfig()) {
  const ledger = new Ledger(config.dbPath);

  const server = http.createServer(async (req, res) => {
    try {
      const webReq = await nodeReqToWebRequest(req);
      const webRes = await handleRequest(webReq, config, ledger);

      const headerObj = {};
      for (const [k, v] of webRes.headers.entries()) {
        headerObj[k] = v;
      }
      res.writeHead(webRes.status, headerObj);
      const buf = Buffer.from(await webRes.arrayBuffer());
      res.end(buf);
    } catch (err) {
      res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: err.message || "Internal Server Error" }));
    }
  });

  return { server, config, ledger };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { server, config } = createServer();
  server.listen(config.port, config.host, () => {
    console.log(`Agent Tip Jar listening on http://${config.host}:${config.port}`);
    console.log(`  Network:    ${config.network.name} (${config.network.caip2})`);
    console.log(
      `  Tip Range:  $${config.minTipUsd}–$${config.maxTipUsd} USDC (default $${config.defaultTipUsd})`
    );
    console.log(
      `  Mode:       ${
        config.mockSettlement
          ? "MOCK SETTLEMENT (offline test)"
          : `LIVE FACILITATOR (${config.facilitatorUrl})`
      }`
    );
    console.log(`  Discovery:  ${config.publicBaseUrl}/llms.txt`);
    console.log(`  A2A Card:   ${config.publicBaseUrl}/.well-known/agent-card.json`);
  });
}
