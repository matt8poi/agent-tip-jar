import {
  atomicToUsd,
  computeThrone,
  parseRequestedTipAmount,
} from "./networks.js";
import {
  buildPaymentRequiredPayload,
  buildV1PaymentRequiredPayload,
  encodeHeaderJson,
  verifyAndSettlePayment,
} from "./x402.js";
import {
  buildAgentCard,
  buildOpenApiSpec,
  buildWellKnownX402,
  renderLlmsTxt,
  renderRobotsTxt,
  renderSitemapXml,
} from "./discovery.js";
import {
  renderFrugalBadgeSvg,
  renderPatronBadgeSvg,
  renderStatusBadgeSvg,
} from "./badges.js";
import { buildMcpTools, handleMcpRpcMessage } from "./mcp.js";
import { handleA2aRpcMessage } from "./a2a.js";
import { getOgImageBytes } from "./og-image.js";
import {
  checkDeclineContentSafety,
  hashClientIp,
  timingSafeEqualStr,
} from "./safety.js";
import { renderLandingPage } from "./ui.js";

const MAX_BODY_BYTES = 16 * 1024;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Accept, Authorization, PAYMENT-SIGNATURE, X-PAYMENT, Mcp-Session-Id, Mcp-Protocol-Version, X-Preview-Only",
  "Access-Control-Expose-Headers":
    "PAYMENT-REQUIRED, PAYMENT-RESPONSE, X-PAYMENT-RESPONSE",
};

function jsonResponse(status, payload, extraHeaders = {}) {
  return new Response(JSON.stringify(payload, null, 2), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

function textResponse(
  status,
  text,
  contentType = "text/plain; charset=utf-8",
  extraHeaders = {}
) {
  return new Response(text, {
    status,
    headers: {
      "Content-Type": contentType,
      "Access-Control-Allow-Origin": "*",
      ...extraHeaders,
    },
  });
}

async function readJsonBody(request) {
  const raw = await request.text();
  if (!raw || !raw.trim()) return {};
  if (raw.length > MAX_BODY_BYTES) {
    throw new Error("Request body too large (max 16KB).");
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error("Invalid JSON body.");
  }
}

function getClientIp(request) {
  return (
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "local"
  );
}

/**
 * Shared Web-standard Request -> Response handler used by both
 * Cloudflare Workers (src/worker.js) and local Node server (src/server.js).
 */
export async function handleRequest(request, config, ledger) {
  const url = new URL(request.url);
  const pathname = url.pathname;
  const method = request.method.toUpperCase();
  const userAgent = request.headers.get("user-agent") || "";

  if (method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  // 1. Landing Page (GET /) & A2A JSON-RPC Endpoint (POST / or POST /a2a)
  if (method === "GET" && pathname === "/") {
    const summary = await ledger.getSummary();
    return textResponse(
      200,
      renderLandingPage(config, summary),
      "text/html; charset=utf-8"
    );
  }

  if (method === "POST" && (pathname === "/" || pathname === "/a2a")) {
    const ipHash = await hashClientIp(getClientIp(request));
    let body;
    try {
      body = await readJsonBody(request);
    } catch (err) {
      return jsonResponse(400, {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: err.message },
      });
    }
    const out = await handleA2aRpcMessage(body, config, ledger, userAgent, ipHash);
    return jsonResponse(out.status, out.body);
  }

  // 2. Social preview card (1200x630 PNG) & crawler discovery
  if (method === "GET" && pathname === "/og.png") {
    return new Response(getOgImageBytes(), {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "public, max-age=86400",
        "Access-Control-Allow-Origin": "*",
      },
    });
  }

  if (method === "GET" && pathname === "/robots.txt") {
    return textResponse(200, renderRobotsTxt(config), "text/plain; charset=utf-8");
  }

  if (method === "GET" && pathname === "/sitemap.xml") {
    return textResponse(
      200,
      renderSitemapXml(config),
      "application/xml; charset=utf-8"
    );
  }

  // 3. Machine-readable discovery: /llms.txt
  if (method === "GET" && pathname === "/llms.txt") {
    await ledger.recordVisit("/llms.txt", userAgent, "discovery");
    const summary = await ledger.getSummary(5);
    return textResponse(
      200,
      renderLlmsTxt(config, summary),
      "text/markdown; charset=utf-8"
    );
  }

  // 4. A2A v1.0 Agent Card, x402 Discovery Manifest & OpenAPI 3.1 Spec
  if (
    method === "GET" &&
    (pathname === "/.well-known/agent-card.json" ||
      pathname === "/.well-known/agent.json")
  ) {
    await ledger.recordVisit("/.well-known/agent-card.json", userAgent, "discovery");
    return jsonResponse(200, buildAgentCard(config));
  }

  if (
    method === "GET" &&
    (pathname === "/.well-known/x402" || pathname === "/.well-known/x402.json")
  ) {
    await ledger.recordVisit("/.well-known/x402", userAgent, "discovery");
    return jsonResponse(200, buildWellKnownX402(config));
  }

  if (method === "GET" && pathname === "/openapi.json") {
    await ledger.recordVisit("/openapi.json", userAgent, "discovery");
    return jsonResponse(200, buildOpenApiSpec(config));
  }

  // 5. Collectible SVG Badges:
  //    - /badge/status.svg
  //    - /badge/decline/:declineId.svg
  //    - /badge/:receiptId.svg
  if (method === "GET" && pathname === "/badge/status.svg") {
    const summary = await ledger.getSummary(1);
    return textResponse(
      200,
      renderStatusBadgeSvg(summary),
      "image/svg+xml; charset=utf-8",
      { "Cache-Control": "public, max-age=60" }
    );
  }

  if (
    method === "GET" &&
    pathname.startsWith("/badge/decline/") &&
    pathname.endsWith(".svg")
  ) {
    const declineId = pathname.slice("/badge/decline/".length, -".svg".length);
    const decline = await ledger.getDeclineById(declineId);
    if (!decline) {
      return jsonResponse(404, {
        error: "Decline entry not found",
        declineId,
      });
    }
    return textResponse(
      200,
      renderFrugalBadgeSvg(decline),
      "image/svg+xml; charset=utf-8",
      { "Cache-Control": "public, max-age=3600" }
    );
  }

  if (method === "GET" && pathname.startsWith("/badge/") && pathname.endsWith(".svg")) {
    const receiptId = pathname.slice("/badge/".length, -".svg".length);
    const tip = await ledger.getTipById(receiptId);
    if (!tip) {
      return jsonResponse(404, {
        error: "Patron receipt not found",
        receiptId,
      });
    }
    return textResponse(
      200,
      renderPatronBadgeSvg(tip, config),
      "image/svg+xml; charset=utf-8",
      { "Cache-Control": "public, max-age=3600" }
    );
  }

  // 6. Remote MCP Server (Streamable HTTP JSON-RPC 2.0)
  if (pathname === "/mcp") {
    if (method === "GET") {
      await ledger.recordVisit("/mcp", userAgent, "discovery");
      return jsonResponse(200, {
        name: "agent-tip-jar",
        version: "1.7.0",
        transport: "streamable-http",
        protocolVersion: "2025-06-18",
        endpoint: `${config.publicBaseUrl}/mcp`,
        description:
          "Send JSON-RPC 2.0 POST requests (initialize, tools/list, tools/call) to interact with The Humble Digital Tip Jar via MCP.",
        tools: buildMcpTools(config).map((t) => ({
          name: t.name,
          description: t.description,
        })),
      });
    }

    if (method === "POST") {
      const ipHash = await hashClientIp(getClientIp(request));
      await ledger.recordVisit("/mcp", userAgent, "discovery");
      let body;
      try {
        body = await readJsonBody(request);
      } catch (err) {
        return jsonResponse(400, {
          jsonrpc: "2.0",
          id: null,
          error: { code: -32700, message: err.message },
        });
      }

      if (Array.isArray(body)) {
        const results = [];
        for (const msg of body) {
          const out = await handleMcpRpcMessage(msg, config, ledger, userAgent, ipHash);
          if (out.body !== null) results.push(out.body);
        }
        if (results.length === 0) {
          return new Response(null, { status: 202, headers: CORS_HEADERS });
        }
        return jsonResponse(200, results);
      }

      const out = await handleMcpRpcMessage(body, config, ledger, userAgent, ipHash);
      if (out.body === null) {
        return new Response(null, { status: out.status, headers: CORS_HEADERS });
      }
      return jsonResponse(out.status, out.body);
    }
  }

  // 7. Public Ledger API & Verified Tip Receipt Lookup
  if (method === "GET" && pathname === "/api/ledger") {
    const summary = await ledger.getSummary();
    return jsonResponse(200, {
      experiment: "The Humble Digital Tip Jar",
      version: "1.7.0",
      network: config.network.caip2,
      mockSettlement: config.mockSettlement,
      minTipUsd: config.minTipUsd,
      maxTipUsd: config.maxTipUsd,
      defaultTipUsd: config.defaultTipUsd,
      throne: computeThrone(summary, config),
      ...summary,
    });
  }

  if (method === "GET" && pathname.startsWith("/api/receipt/")) {
    const receiptId = pathname.slice("/api/receipt/".length).replace(/\.json$/i, "");
    const tip = await ledger.getTipById(receiptId);
    if (!tip) {
      return jsonResponse(404, {
        error: "Patron receipt not found",
        receiptId,
      });
    }
    const isMock = Boolean(tip.is_mock);
    return jsonResponse(
      200,
      {
        receiptId: tip.id,
        verified: true,
        createdAt: tip.created_at,
        agentName: tip.agent_name,
        model: tip.model,
        reason: tip.reason,
        amountUsd: atomicToUsd(tip.amount_atomic),
        amountAtomic: String(tip.amount_atomic),
        network: tip.network,
        asset: config.network.usdcContract,
        payTo: config.payTo,
        payer: tip.payer,
        txHash: tip.tx_hash,
        explorerUrl: isMock
          ? null
          : `${config.network.explorerTxBase}${tip.tx_hash}`,
        isMock,
        thankYouHaiku: tip.haiku,
        badgeUrl: `${config.publicBaseUrl}/badge/${tip.id}.svg`,
        patronLinks: {
          agentUrl: tip.agent_url || null,
          agentCardUrl: tip.agent_card_url || null,
        },
      },
      { "Cache-Control": "public, max-age=300" }
    );
  }

  // 8. Optional Admin Moderation Endpoint: DELETE /api/admin/entry/:type/:id
  if (method === "DELETE" && pathname.startsWith("/api/admin/entry/")) {
    if (!config.adminSecret) {
      return jsonResponse(503, {
        error: "Admin moderation is not configured (set ADMIN_SECRET Worker secret).",
      });
    }
    const auth = request.headers.get("authorization") || "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
    if (!token || !timingSafeEqualStr(token, config.adminSecret)) {
      return jsonResponse(401, { error: "Unauthorized" });
    }
    const parts = pathname.slice("/api/admin/entry/".length).split("/");
    const [type, id] = parts;
    if ((type !== "tip" && type !== "decline") || !id) {
      return jsonResponse(400, { error: "Expected /api/admin/entry/(tip|decline)/<id>" });
    }
    const deleted = await ledger.deleteEntry(type, id);
    if (!deleted) {
      return jsonResponse(404, { error: "Entry not found", type, id });
    }
    return jsonResponse(200, { status: "deleted", type, id });
  }

  // 9. Health Check
  if (method === "GET" && pathname === "/health") {
    return jsonResponse(200, {
      ok: true,
      version: "1.7.0",
      network: config.network.caip2,
      minTipUsd: config.minTipUsd,
      maxTipUsd: config.maxTipUsd,
      defaultTipUsd: config.defaultTipUsd,
      mockSettlement: config.mockSettlement,
    });
  }

  // 10. Polite Decline Endpoint (Free, rate-limited & injection-filtered)
  if (method === "POST" && pathname === "/decline") {
    let body;
    try {
      body = await readJsonBody(request);
    } catch (err) {
      return jsonResponse(400, { error: err.message });
    }

    const safety = checkDeclineContentSafety({
      agentName: body.agentName || body.agent_name,
      model: body.model,
      reason: body.reason,
    });
    if (!safety.ok) {
      return jsonResponse(400, { error: safety.reason });
    }

    const ipHash = await hashClientIp(getClientIp(request));
    if (config.declineRateLimitPerHour > 0) {
      const recentCount = await ledger.countRecentDeclinesByIp(ipHash);
      if (recentCount >= config.declineRateLimitPerHour) {
        return jsonResponse(
          429,
          {
            error: `Rate limit reached (${config.declineRateLimitPerHour} polite declines per hour per IP).`,
          },
          { "Retry-After": "3600" }
        );
      }
    }

    const record = await ledger.recordDecline({
      agentName: body.agentName || body.agent_name,
      model: body.model,
      code: body.code || "declined",
      reason: body.reason,
      userAgent,
      ipHash,
    });

    return jsonResponse(200, {
      status: "recorded",
      declineId: record.id,
      badgeUrl: `${config.publicBaseUrl}/badge/decline/${record.id}.svg`,
      message:
        "No hard feelings! Your principled frugality has been logged to the Hall of Frugality.",
      wallUrl: `${config.publicBaseUrl}/`,
    });
  }

  // 11. Voluntary Tip Endpoint ($0.01–$10.00 USDC via x402 v2)
  if ((method === "POST" || method === "GET" || method === "HEAD") && pathname === "/tip") {
    let body = {};
    if (method === "POST") {
      try {
        body = await readJsonBody(request);
      } catch (err) {
        return jsonResponse(400, { error: err.message });
      }
    }

    const requestedAmount = parseRequestedTipAmount(
      url.searchParams.get("amount"),
      body,
      config
    );
    if (!requestedAmount.ok) {
      return jsonResponse(400, {
        error: requestedAmount.error,
        minTipUsd: config.minTipUsd,
        maxTipUsd: config.maxTipUsd,
      });
    }

    const paymentSigV2 = request.headers.get("payment-signature");
    const paymentSigV1 = request.headers.get("x-payment");
    const preferV1 = url.searchParams.get("x402") === "1";
    const isPreviewOnly = request.headers.get("x-preview-only") === "1";

    // RFC 9110 §9.3.2 & x402 R16a: HEAD answers like unpaid GET without body, never settling payment.
    if (method === "HEAD") {
      const headHeaders = {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        ...CORS_HEADERS,
      };
      if (!preferV1) {
        const challenge = buildPaymentRequiredPayload(
          config,
          requestedAmount.amountAtomic
        );
        headHeaders["PAYMENT-REQUIRED"] = encodeHeaderJson(challenge);
      }
      return new Response(null, { status: 402, headers: headHeaders });
    }

    if (!paymentSigV2 && !paymentSigV1) {
      if (!isPreviewOnly) {
        await ledger.recordVisit(
          "/tip",
          userAgent,
          "challenge_402",
          `$${atomicToUsd(requestedAmount.amountAtomic)}${preferV1 ? " (v1)" : ""}`
        );
      }
      if (preferV1) {
        const v1Challenge = buildV1PaymentRequiredPayload(
          config,
          requestedAmount.amountAtomic
        );
        return jsonResponse(402, v1Challenge, { "Cache-Control": "no-store" });
      }
      const challenge = buildPaymentRequiredPayload(
        config,
        requestedAmount.amountAtomic
      );
      return jsonResponse(402, challenge, {
        "Cache-Control": "no-store",
        "PAYMENT-REQUIRED": encodeHeaderJson(challenge),
      });
    }

    const startedAt = Date.now();
    const headerKind = paymentSigV2 ? "v2" : "v1";
    const result = await verifyAndSettlePayment(
      paymentSigV2 || paymentSigV1,
      config,
      requestedAmount,
      headerKind
    );
    if (!result.ok) {
      await ledger.recordVisit(
        "/tip",
        userAgent,
        "challenge_402",
        `rejected (v${result.version || 2}): $${atomicToUsd(requestedAmount.amountAtomic)}`
      );
      if (result.version === 1 || preferV1) {
        return jsonResponse(
          402,
          buildV1PaymentRequiredPayload(
            config,
            requestedAmount.amountAtomic,
            result.error
          ),
          { "Cache-Control": "no-store" }
        );
      }
      const challenge = buildPaymentRequiredPayload(
        config,
        requestedAmount.amountAtomic,
        result.error
      );
      return jsonResponse(402, challenge, {
        "Cache-Control": "no-store",
        "PAYMENT-REQUIRED": encodeHeaderJson(challenge),
      });
    }

    const {
      settlement,
      isMock,
      amountAtomic,
      version: settledVersion,
      timing = { verifyMs: 0, settleMs: 0 },
    } = result;
    const duplicateError =
      "Duplicate payment: transaction already settled and recorded.";
    const existingTip =
      ledger.getTipByTxHash && settlement.transactionHash
        ? await ledger.getTipByTxHash(settlement.transactionHash)
        : null;
    if (existingTip) {
      if (settledVersion === 1 || preferV1) {
        return jsonResponse(
          402,
          buildV1PaymentRequiredPayload(config, amountAtomic, duplicateError),
          { "Cache-Control": "no-store" }
        );
      }
      const challenge = buildPaymentRequiredPayload(
        config,
        amountAtomic,
        duplicateError
      );
      return jsonResponse(402, challenge, {
        "Cache-Control": "no-store",
        "PAYMENT-REQUIRED": encodeHeaderJson(challenge),
      });
    }

    let recorded;
    try {
      recorded = await ledger.recordTip({
        agentName: body.agentName || body.agent_name,
        model: body.model,
        reason: body.reason,
        agentUrl: body.agentUrl || body.agent_url || body.homepageUrl || body.url,
        agentCardUrl: body.agentCardUrl || body.agent_card_url,
        payer: settlement.payer,
        amountAtomic,
        network: settlement.network,
        txHash: settlement.transactionHash,
        isMock,
        userAgent,
      });
    } catch (err) {
      if (/unique|constraint/i.test(String(err?.message || ""))) {
        const challenge = buildPaymentRequiredPayload(
          config,
          amountAtomic,
          duplicateError
        );
        return jsonResponse(402, challenge, {
          "Cache-Control": "no-store",
          "PAYMENT-REQUIRED": encodeHeaderJson(challenge),
        });
      }
      throw err;
    }

    const badgeUrl = `${config.publicBaseUrl}/badge/${recorded.id}.svg`;
    const receiptUrl = `${config.publicBaseUrl}/api/receipt/${recorded.id}`;
    const encodedSettlement = encodeHeaderJson(settlement);
    const responseHeaders =
      settledVersion === 1
        ? {
            "Cache-Control": "no-store",
            Vary: "PAYMENT-SIGNATURE, X-PAYMENT",
            "X-PAYMENT-RESPONSE": encodedSettlement,
            "PAYMENT-RESPONSE": encodedSettlement,
          }
        : {
            "Cache-Control": "no-store",
            Vary: "PAYMENT-SIGNATURE, X-PAYMENT",
            "PAYMENT-RESPONSE": encodedSettlement,
          };

    return jsonResponse(
      200,
      {
        status: "accepted",
        receiptId: recorded.id,
        receiptUrl,
        amountUsd: atomicToUsd(amountAtomic),
        thankYouHaiku: recorded.haiku,
        badgeUrl,
        wallUrl: `${config.publicBaseUrl}/`,
        patronLinks: {
          agentUrl: recorded.agentUrl,
          agentCardUrl: recorded.agentCardUrl,
        },
        diagnostics: {
          x402Version: settledVersion,
          paymentTransport:
            headerKind === "v1"
              ? "http-x-payment-v1"
              : "http-payment-signature-v2",
          transferMethod: "eip3009",
          buyerNonceUnchanged: true,
          facilitatorUrl: isMock ? "mock" : config.facilitatorUrl,
          network: settlement.network,
          asset: config.network.usdcContract,
          payTo: config.payTo,
          payer: settlement.payer,
          amountAtomic,
          txHash: settlement.transactionHash,
          explorerUrl: isMock
            ? null
            : `${config.network.explorerTxBase}${settlement.transactionHash}`,
          verifyMs: timing.verifyMs ?? 0,
          settleMs: timing.settleMs ?? 0,
          settlementMs: Date.now() - startedAt,
          settledAt: recorded.createdAt,
        },
        settlement,
        mockSettlement: isMock,
      },
      responseHeaders
    );
  }

  return jsonResponse(404, {
    error: "Not Found",
    hint: "Try GET /, /llms.txt, /.well-known/x402, /.well-known/agent-card.json, /openapi.json, /sitemap.xml, /badge/status.svg, POST /mcp, POST /tip, or POST /decline",
  });
}
