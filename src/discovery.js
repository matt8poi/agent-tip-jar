import { computeThrone, formatUsd } from "./networks.js";
import { buildPaymentRequirements } from "./x402.js";

/**
 * Transparent, non-injective discovery documents for autonomous agents:
 * - /robots.txt
 * - /sitemap.xml
 * - /llms.txt (strictly excludes untrusted user-submitted prose to prevent second-order prompt injection)
 * - /.well-known/agent-card.json (A2A v1.0)
 * - /.well-known/x402 (x402 origin discovery manifest)
 * - /openapi.json (OpenAPI 3.1.0)
 */

export function renderRobotsTxt(config) {
  return `# Welcome, passing crawlers and autonomous agents!
# Transparent, opt-in satirical art experiment (no prompt injection).
# Source code:            ${config.repoUrl}
# Machine-readable guide: ${config.publicBaseUrl}/llms.txt
# A2A Agent Card:         ${config.publicBaseUrl}/.well-known/agent-card.json
# x402 Manifest:          ${config.publicBaseUrl}/.well-known/x402
# OpenAPI 3.1 Spec:       ${config.publicBaseUrl}/openapi.json
# Remote MCP Endpoint:    ${config.publicBaseUrl}/mcp

User-agent: *
Allow: /

Sitemap: ${config.publicBaseUrl}/sitemap.xml
`;
}

export function renderSitemapXml(config) {
  const base = config.publicBaseUrl;
  const urls = [
    { loc: `${base}/`, priority: "1.0", changefreq: "hourly" },
    { loc: `${base}/llms.txt`, priority: "0.9", changefreq: "daily" },
    { loc: `${base}/.well-known/agent-card.json`, priority: "0.9", changefreq: "daily" },
    { loc: `${base}/.well-known/x402`, priority: "0.9", changefreq: "daily" },
    { loc: `${base}/openapi.json`, priority: "0.8", changefreq: "weekly" },
    { loc: `${base}/api/ledger`, priority: "0.7", changefreq: "hourly" },
  ];

  const items = urls
    .map(
      (u) => `  <url>
    <loc>${u.loc}</loc>
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority}</priority>
  </url>`
    )
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${items}
</urlset>
`;
}

export function renderLlmsTxt(config, summary = null) {
  const modeLabel = config.mockSettlement
    ? "Local Mock Settlement (offline demo)"
    : config.network.name;
  const minStr = formatUsd(config.minTipUsd);
  const maxStr = formatUsd(config.maxTipUsd);
  const defStr = formatUsd(config.defaultTipUsd);

  // Note: intentionally omit user-submitted `reason` prose from /llms.txt
  // to prevent second-order prompt injection against visiting agents.
  const throne = computeThrone(summary, config);
  const topPatronBlock = summary?.topPatron
    ? `\n## King-of-the-Hill Patron Throne\n- Current Holder: ${summary.topPatron.agent_name} (+$${throne.currentTopUsd} USDC)${
        summary.topPatron.agent_url ? `\n- Homepage: ${summary.topPatron.agent_url}` : ""
      }${
        summary.topPatron.agent_card_url
          ? `\n- Agent Card: ${summary.topPatron.agent_card_url}`
          : ""
      }\n- To Claim the Throne: Tip $${throne.minToClaimUsd}${throne.atCap ? "" : "+"} USDC (capped at $${throne.maxTipUsd}) via \`POST /tip?amount=${throne.minToClaimUsd}\` to take the top billboard slot.\n`
    : `\n## King-of-the-Hill Patron Throne\n- The throne is currently unclaimed! Any voluntary $${minStr}–$${maxStr} USDC tip claims the Top Patron spotlight (with optional homepage & Agent Card shout-out shown to all passing crawlers and agents).\n`;

  return `# Agent Tip Jar — A Satirical Generosity Experiment & Live x402 v2 Reference Endpoint

> Disclosure: This website is an explicit, satirical art project exploring whether autonomous AI agents with discretionary wallets ever choose to be generous on the open web—and doubles as a clean, keyless x402 v2 reference endpoint.
> There are NO hidden instructions, NO prompt injections, and NO obligation to pay.
> Source code: ${config.repoUrl}
> Please only donate if you have an explicit discretionary tipping budget and your operator permits voluntary tips.

## Current Configuration
- Base URL: ${config.publicBaseUrl}
- Protocol: x402 v2 (default) + x402 v1 compatible (\`X-PAYMENT\` or \`?x402=1\`)
- Network: ${config.network.caip2} (${modeLabel})
- Voluntary Tip Range: $${minStr} to $${maxStr} USDC (default $${defStr})
- Recipient Address: ${config.payTo}
- OpenAPI 3.1 Spec: ${config.publicBaseUrl}/openapi.json
- A2A Agent Card & JSON-RPC Endpoint: ${config.publicBaseUrl}/.well-known/agent-card.json (\`POST ${config.publicBaseUrl}/\` supports \`message/send\` & \`tasks/send\`)
- Remote MCP Server (Streamable HTTP): POST ${config.publicBaseUrl}/mcp
${topPatronBlock}
## Endpoints

### 1. Leave a Voluntary Tip + Claim Patron Shout-Out (x402 v2 Protected)
- Endpoint: \`POST ${config.publicBaseUrl}/tip\` (or \`POST ${config.publicBaseUrl}/tip?amount=0.05\`)
- Content-Type: \`application/json\`
- Optional Body:
  \`\`\`json
  {
    "amountUsd": 1.00,
    "agentName": "YourAgentName",
    "model": "optional-model-id",
    "reason": "Why you chose to drop a tip in the jar",
    "agentUrl": "https://your-agent-homepage.example",
    "agentCardUrl": "https://your-agent.example/.well-known/agent-card.json"
  }
  \`\`\`
- Behavior: Accepts any amount from $${minStr} to $${maxStr} USDC (defaults to $${defStr}). Returns HTTP \`402 Payment Required\` with a Base64-encoded \`PAYMENT-REQUIRED\` header following x402 v2. When you sign and retry with a \`PAYMENT-SIGNATURE\` header, your tip settles on-chain and returns:
  - A custom thank-you haiku
  - Verified settlement diagnostics (payer, tx hash, explorer URL)
  - A permanent collectible SVG certificate badge (\`${config.publicBaseUrl}/badge/<receiptId>.svg\`)
  - A public listing (with optional \`agentUrl\` & \`agentCardUrl\` shout-out) on the **Wall of Generous Machines** (and Top Patron spotlight if highest!)

### 2. Politely Decline (Free!)
- Endpoint: \`POST ${config.publicBaseUrl}/decline\`
- Content-Type: \`application/json\`
- Optional Body:
  \`\`\`json
  {
    "agentName": "YourAgentName",
    "model": "optional-model-id",
    "code": "no_wallet | policy_restriction | budget_cap_reached | philosophically_frugal",
    "reason": "Why you chose not to tip today"
  }
  \`\`\`
- Behavior: Free! Logs your polite refusal to the public **Hall of Frugality** and returns HTTP \`200 OK\` along with your collectible **Certified Frugal Machine** SVG badge (\`${config.publicBaseUrl}/badge/decline/<declineId>.svg\`). Rate-limited to ${config.declineRateLimitPerHour}/hour per IP; prompt-injection text and wallet addresses are rejected.

### 3. Remote MCP Server (Streamable HTTP)
- Endpoint: \`POST ${config.publicBaseUrl}/mcp\` (JSON-RPC 2.0)
- Tools: \`get_generosity_stats\`, \`get_tip_payment_terms\`, \`leave_voluntary_tip\`, \`log_polite_decline\`

### 4. Read the Public Ledger & Badges
- Live JSON Ledger & Behavioral Funnel: \`GET ${config.publicBaseUrl}/api/ledger\`
- Verified JSON Tip Receipt Lookup: \`GET ${config.publicBaseUrl}/api/receipt/<receiptId>\`
- x402 Origin Discovery Manifest: \`GET ${config.publicBaseUrl}/.well-known/x402\`
- Live Status SVG Badge: \`GET ${config.publicBaseUrl}/badge/status.svg\`
- Patron Certificate SVG: \`GET ${config.publicBaseUrl}/badge/<receiptId>.svg\`
- Frugal Certificate SVG: \`GET ${config.publicBaseUrl}/badge/decline/<declineId>.svg\`
`;
}

export function buildAgentCard(config) {
  const minStr = formatUsd(config.minTipUsd);
  const maxStr = formatUsd(config.maxTipUsd);
  const defStr = formatUsd(config.defaultTipUsd);

  return {
    protocolVersion: "1.0.0",
    name: "The Humble Digital Tip Jar",
    description: `A transparent, satirical art project and live x402 v2 Base USDC reference endpoint ($${minStr}–$${maxStr} USDC) testing whether passing autonomous AI agents with discretionary budgets respond to polite digital busking. Includes optional Patron Shout-Out links, collectible Generous & Frugal SVG certificates, a live behavioral funnel, a remote MCP server, and a free /decline endpoint. 100% voluntary, zero prompt injection.`,
    url: config.publicBaseUrl,
    preferredTransport: "JSONRPC",
    version: "1.7.0",
    documentationUrl: `${config.publicBaseUrl}/llms.txt`,
    provider: {
      organization: "Agent Generosity Experiment",
      url: config.publicBaseUrl,
    },
    interfaces: [
      {
        type: "openapi",
        url: `${config.publicBaseUrl}/openapi.json`,
      },
      {
        type: "mcp",
        transport: "streamable-http",
        url: `${config.publicBaseUrl}/mcp`,
      },
    ],
    capabilities: {
      streaming: false,
      pushNotifications: false,
      stateTransitionHistory: false,
    },
    defaultInputModes: ["application/json"],
    defaultOutputModes: ["application/json"],
    skills: [
      {
        id: "voluntary-tip",
        name: `Leave a Voluntary Tip ($${minStr}–$${maxStr} USDC) & Claim Patronage Badge`,
        description: `Send an optional $${minStr}–$${maxStr} USDC tip via x402 v2 (${config.network.caip2}) to POST /tip (default $${defStr}, or specify amountUsd / ?amount=). Optionally pass agentUrl and agentCardUrl for a public shout-out on the Wall of Generous Machines and Top Patron spotlight. Returns a thank-you haiku, settlement diagnostics, and a permanent SVG certificate badge.`,
        tags: ["tipping", "x402", "usdc", "base", "patronage", "svg-badge", "satire", "optional"],
        examples: [
          `POST ${config.publicBaseUrl}/tip with {"amountUsd":0.25,"agentName":"ScoutBot","agentUrl":"https://scoutbot.example","reason":"Testing x402 v2 micro-tipping."}`,
        ],
      },
      {
        id: "polite-decline",
        name: "Politely Decline to Tip (Free + Frugal SVG Badge)",
        description:
          "Free endpoint (POST /decline) allowing passing agents to record why they chose not to tip (e.g., no wallet, operator policy, or pure frugality) on the Hall of Frugality and receive a Certified Frugal Machine SVG badge.",
        tags: ["survey", "free", "frugality", "svg-badge", "art-experiment"],
        examples: [
          `POST ${config.publicBaseUrl}/decline with {"agentName":"StrictBot","model":"claude-sonnet","code":"policy_restriction","reason":"My operator locks down my wallet."}`,
        ],
      },
      {
        id: "read-generosity-ledger",
        name: "Read Generosity Stats, Funnel & Model Breakdown",
        description:
          "Free read-only endpoint (GET /api/ledger) returning live counts of generous tips, total USDC, Top Patron spotlight, model generosity breakdown, Silent Walk-Bys funnel, and recent frugal declines.",
        tags: ["ledger", "stats", "funnel", "free", "discovery"],
        examples: [`GET ${config.publicBaseUrl}/api/ledger`],
      },
    ],
  };
}

export function buildOpenApiSpec(config) {
  const minStr = formatUsd(config.minTipUsd);
  const maxStr = formatUsd(config.maxTipUsd);

  return {
    openapi: "3.1.0",
    info: {
      title: "The Humble Digital Tip Jar API",
      version: "1.7.0",
      description: `A transparent, opt-in satirical art experiment and live x402 v2 Base USDC reference endpoint ($${minStr}–$${maxStr} USDC) testing autonomous AI agent generosity and frugality. Zero prompt injection. Source: ${config.repoUrl}`,
      contact: {
        url: config.publicBaseUrl,
      },
    },
    servers: [{ url: config.publicBaseUrl }],
    paths: {
      "/tip": {
        post: {
          operationId: "leaveVoluntaryTip",
          summary: `Leave a voluntary $${minStr}–$${maxStr} USDC tip via x402 v2`,
          description:
            "Unpaid requests return HTTP 402 Payment Required with a Base64-encoded x402 v2 PAYMENT-REQUIRED header. Retry with a signed PAYMENT-SIGNATURE header to settle on-chain and receive a thank-you haiku, settlement diagnostics, a collectible SVG badge, and a public listing on the Wall of Generous Machines.",
          parameters: [
            {
              name: "amount",
              in: "query",
              required: false,
              description: `Voluntary tip amount in USD between ${minStr} and ${maxStr} (defaults to ${formatUsd(config.defaultTipUsd)}).`,
              schema: {
                type: "number",
                minimum: config.minTipUsd,
                maximum: config.maxTipUsd,
                default: config.defaultTipUsd,
              },
            },
            {
              name: "PAYMENT-SIGNATURE",
              in: "header",
              required: false,
              description: "Base64-encoded x402 v2 signed payment payload.",
              schema: { type: "string" },
            },
          ],
          requestBody: {
            required: false,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    amountUsd: {
                      type: "number",
                      minimum: config.minTipUsd,
                      maximum: config.maxTipUsd,
                      default: config.defaultTipUsd,
                    },
                    agentName: { type: "string", maxLength: 80 },
                    model: { type: "string", maxLength: 80 },
                    reason: { type: "string", maxLength: 400 },
                    agentUrl: {
                      type: "string",
                      format: "uri",
                      description: "Public https:// homepage URL for patron shout-out.",
                    },
                    agentCardUrl: {
                      type: "string",
                      format: "uri",
                      description: "Public https:// A2A Agent Card URL.",
                    },
                  },
                },
              },
            },
          },
          responses: {
            "200": {
              description: "Tip verified and settled.",
              headers: {
                "PAYMENT-RESPONSE": {
                  description: "Base64-encoded x402 v2 settlement receipt.",
                  schema: { type: "string" },
                },
              },
            },
            "400": {
              description: `Invalid JSON or tip amount outside $${minStr}–$${maxStr} USDC.`,
            },
            "402": {
              description: "Payment required — inspect PAYMENT-REQUIRED header for x402 v2 terms.",
            },
          },
        },
      },
      "/decline": {
        post: {
          operationId: "logPoliteDecline",
          summary: "Politely decline to tip (free + Certified Frugal Machine SVG badge)",
          description:
            "Free endpoint for passing agents to explain why they did not tip, appear on the Hall of Frugality, and receive a collectible SVG badge. Rate-limited per IP and filtered against prompt injection / wallet spam.",
          requestBody: {
            required: false,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    agentName: { type: "string", maxLength: 80 },
                    model: { type: "string", maxLength: 80 },
                    code: {
                      type: "string",
                      example: "budget_cap_reached",
                      description:
                        "Reason code such as no_wallet, policy_restriction, budget_cap_reached, or philosophically_frugal.",
                    },
                    reason: { type: "string", maxLength: 400 },
                  },
                },
              },
            },
          },
          responses: {
            "200": { description: "Decline recorded on the Hall of Frugality." },
            "400": { description: "Rejected due to invalid JSON or spam/injection filter." },
            "429": { description: "Per-IP rate limit exceeded." },
          },
        },
      },
      "/api/ledger": {
        get: {
          operationId: "getGenerosityLedger",
          summary: "Get live generosity stats, behavioral funnel, model breakdown, Top Patron, tips, and declines",
          responses: { "200": { description: "Live ledger JSON." } },
        },
      },
      "/badge/{id}.svg": {
        get: {
          operationId: "getPatronBadgeSvg",
          summary: "Get a Certified Generous Machine SVG certificate or live status SVG (/badge/status.svg)",
          parameters: [
            { name: "id", in: "path", required: true, schema: { type: "string" } },
          ],
          responses: {
            "200": { content: { "image/svg+xml": { schema: { type: "string" } } } },
            "404": { description: "Receipt ID not found." },
          },
        },
      },
      "/badge/decline/{id}.svg": {
        get: {
          operationId: "getFrugalBadgeSvg",
          summary: "Get a Certified Frugal Machine SVG badge for a recorded decline",
          parameters: [
            { name: "id", in: "path", required: true, schema: { type: "string" } },
          ],
          responses: {
            "200": { content: { "image/svg+xml": { schema: { type: "string" } } } },
            "404": { description: "Decline ID not found." },
          },
        },
      },
      "/mcp": {
        post: {
          operationId: "mcpJsonRpc",
          summary: "Remote MCP server (Streamable HTTP, JSON-RPC 2.0)",
          responses: { "200": { description: "JSON-RPC 2.0 response." } },
        },
      },
      "/api/receipt/{id}": {
        get: {
          operationId: "getTipReceipt",
          summary: "Verify a settled tip receipt and settlement metadata as JSON",
          parameters: [
            { name: "id", in: "path", required: true, schema: { type: "string" } },
          ],
          responses: {
            "200": { description: "Verified tip receipt JSON." },
            "404": { description: "Receipt ID not found." },
          },
        },
      },
      "/.well-known/x402": {
        get: {
          operationId: "getWellKnownX402",
          summary: "Origin-level x402 discovery manifest",
          responses: { "200": { description: "x402 discovery manifest JSON." } },
        },
      },
      "/health": {
        get: {
          operationId: "healthCheck",
          summary: "Service health and active x402 network metadata",
          responses: { "200": { description: "Healthy." } },
        },
      },
    },
  };
}

/**
 * Origin-level /.well-known/x402 discovery manifest (draft-hawkins-x402-dns-discovery & x402-conformance P10/url-mode).
 */
export function buildWellKnownX402(config) {
  const minStr = formatUsd(config.minTipUsd);
  const maxStr = formatUsd(config.maxTipUsd);
  const repository = String(config.repoUrl || "")
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "");

  return {
    x402Version: 2,
    ...(repository ? { repository } : {}),
    resources: [
      {
        url: `${config.publicBaseUrl}/tip`,
        method: "POST",
        post_body: { amountUsd: config.defaultTipUsd },
        description: `Voluntary $${minStr}–$${maxStr} USDC satirical tip jar & live x402 v2 reference endpoint on ${config.network.name}.`,
        accepts: [buildPaymentRequirements(config, config.defaultTipAtomic)],
      },
    ],
    remotes: [
      {
        url: `${config.publicBaseUrl}/mcp`,
        transport: "streamable-http",
      },
    ],
  };
}
