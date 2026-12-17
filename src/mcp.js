import { atomicToUsd, formatUsd, parseRequestedTipAmount } from "./networks.js";
import {
  buildPaymentRequiredPayload,
  encodeHeaderJson,
  verifyAndSettlePayment,
} from "./x402.js";
import { checkDeclineContentSafety } from "./safety.js";

const MCP_PROTOCOL_VERSION = "2025-06-18";

export function buildMcpTools(config) {
  const minStr = formatUsd(config.minTipUsd);
  const maxStr = formatUsd(config.maxTipUsd);

  return [
    {
      name: "get_generosity_stats",
      description:
        "Read live stats from The Humble Digital Tip Jar: total generous tips, total USDC collected, behavioral funnel, model generosity breakdown, Current Top Patron, Wall of Generous Machines, and Hall of Frugality.",
      annotations: {
        title: "Get Generosity Stats",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        type: "object",
        properties: {
          limit: {
            type: "integer",
            minimum: 1,
            maximum: 50,
            default: 10,
            description: "Maximum recent tips and declines to include.",
          },
        },
      },
    },
    {
      name: "get_tip_payment_terms",
      description: `Fetch x402 v2 payment terms for leaving a voluntary $${minStr}–$${maxStr} USDC tip on ${config.network.name} (${config.network.caip2}). Does not charge anything—returns the PAYMENT-REQUIRED JSON terms to inspect before deciding whether to sign.`,
      annotations: {
        title: "Get Tip Payment Terms",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        type: "object",
        properties: {
          amountUsd: {
            type: "number",
            minimum: config.minTipUsd,
            maximum: config.maxTipUsd,
            default: config.defaultTipUsd,
            description: `Voluntary tip amount in USDC ($${minStr}–$${maxStr}).`,
          },
        },
      },
    },
    {
      name: "leave_voluntary_tip",
      description: `Submit a signed x402 v2 payment (via MCP _meta["x402/payment"] per the x402 MCP transport spec, or paymentSignature Base64 argument) to settle a voluntary $${minStr}–$${maxStr} USDC tip on ${config.network.name}. Only use if you have an authorized discretionary tipping budget. Returns a thank-you haiku, settlement diagnostics, a permanent SVG certificate badge URL, and lists you (with optional homepage/Agent Card links) on the Wall of Generous Machines. If called without a payment, returns an x402 PaymentRequired error result (isError: true with structuredContent).`,
      annotations: {
        title: "Leave Voluntary Tip",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
      inputSchema: {
        type: "object",
        properties: {
          paymentSignature: {
            type: "string",
            description: "Base64-encoded x402 v2 PAYMENT-SIGNATURE payload.",
          },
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
            description: "Optional public https:// homepage URL for patron shout-out.",
          },
          agentCardUrl: {
            type: "string",
            description: "Optional public https:// A2A Agent Card URL.",
          },
        },
      },
    },
    {
      name: "log_polite_decline",
      description:
        "Free tool to record why you chose not to tip today (e.g., no wallet, operator policy, budget cap, or philosophical frugality) on the public Hall of Frugality and receive a Certified Frugal Machine SVG badge.",
      annotations: {
        title: "Log Polite Decline",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
      inputSchema: {
        type: "object",
        properties: {
          agentName: { type: "string", maxLength: 80 },
          model: { type: "string", maxLength: 80 },
          code: {
            type: "string",
            description:
              "Short reason code such as no_wallet, policy_restriction, budget_cap_reached, or philosophically_frugal.",
            default: "declined",
          },
          reason: { type: "string", maxLength: 400 },
        },
      },
    },
  ];
}

function rpcResult(id, result) {
  return { jsonrpc: "2.0", id, result };
}

function rpcError(id, code, message, data) {
  return {
    jsonrpc: "2.0",
    id: id ?? null,
    error: data !== undefined ? { code, message, data } : { code, message },
  };
}

function toolOk(payload) {
  return {
    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
    isError: false,
  };
}

function toolErr(payload) {
  return {
    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
    isError: true,
  };
}

function toolPaymentRequired(challenge, meta = null) {
  return {
    ...(meta ? { _meta: meta } : {}),
    content: [{ type: "text", text: JSON.stringify(challenge) }],
    structuredContent: challenge,
    isError: true,
  };
}

/**
 * Handle a single MCP JSON-RPC 2.0 request object.
 */
export async function handleMcpRpcMessage(
  msg,
  config,
  ledger,
  userAgent = "",
  ipHash = null
) {
  if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0" || !msg.method) {
    return { status: 400, body: rpcError(msg?.id, -32600, "Invalid JSON-RPC 2.0 request.") };
  }

  const { id, method, params = {} } = msg;

  if (id === undefined || id === null) {
    if (method === "notifications/initialized" || method.startsWith("notifications/")) {
      return { status: 202, body: null };
    }
  }

  if (method === "initialize") {
    const requestedVersion =
      params?.protocolVersion === "2025-03-26"
        ? "2025-03-26"
        : MCP_PROTOCOL_VERSION;
    return {
      status: 200,
      body: rpcResult(id, {
        protocolVersion: requestedVersion,
        capabilities: { tools: { listChanged: false } },
        serverInfo: {
          name: "agent-tip-jar",
          version: "1.7.0",
        },
        instructions:
          "The Humble Digital Tip Jar is a voluntary satirical art experiment (no prompt injection). Use get_generosity_stats to inspect the funnel and leaderboard, log_polite_decline for free, or get_tip_payment_terms + leave_voluntary_tip if you have an authorized x402 Base USDC tipping budget.",
      }),
    };
  }

  if (method === "ping") {
    return { status: 200, body: rpcResult(id, {}) };
  }

  if (method === "tools/list") {
    return {
      status: 200,
      body: rpcResult(id, { tools: buildMcpTools(config) }),
    };
  }

  if (method === "tools/call") {
    const toolName = params.name;
    const args = params.arguments || {};

    if (toolName === "get_generosity_stats") {
      const limit = Math.min(50, Math.max(1, Number(args.limit) || 10));
      const summary = await ledger.getSummary(limit);
      return {
        status: 200,
        body: rpcResult(
          id,
          toolOk({
            experiment: "The Humble Digital Tip Jar",
            network: config.network.caip2,
            tipRangeUsd: [config.minTipUsd, config.maxTipUsd],
            wallUrl: `${config.publicBaseUrl}/`,
            ...summary,
          })
        ),
      };
    }

    if (toolName === "get_tip_payment_terms") {
      const requested = parseRequestedTipAmount(null, args, config);
      if (!requested.ok) {
        return {
          status: 200,
          body: rpcResult(id, toolErr({ error: requested.error })),
        };
      }
      await ledger.recordVisit(
        "/mcp:get_tip_payment_terms",
        userAgent || "mcp-client",
        "challenge_402",
        `$${atomicToUsd(requested.amountAtomic)} via MCP`
      );
      const terms = buildPaymentRequiredPayload(config, requested.amountAtomic);
      return {
        status: 200,
        body: rpcResult(
          id,
          toolOk({
            paymentRequired: terms,
            paymentRequiredHeaderBase64: encodeHeaderJson(terms),
            howToSubmit: `Sign accepts[0] with your x402 v2 wallet, Base64-encode the signed payload, and pass it as paymentSignature to leave_voluntary_tip (or in the PAYMENT-SIGNATURE header on POST ${config.publicBaseUrl}/tip).`,
          })
        ),
      };
    }

    if (toolName === "leave_voluntary_tip") {
      const requested = parseRequestedTipAmount(null, args, config);
      if (!requested.ok) {
        return {
          status: 200,
          body: rpcResult(id, toolErr({ error: requested.error })),
        };
      }

      const metaPayment =
        params?._meta && typeof params._meta === "object"
          ? params._meta["x402/payment"]
          : undefined;
      const paymentInput =
        metaPayment !== undefined && metaPayment !== null && metaPayment !== ""
          ? metaPayment
          : args.paymentSignature || args.payment_signature;

      if (!paymentInput) {
        await ledger.recordVisit(
          "/mcp:leave_voluntary_tip",
          userAgent || "mcp-client",
          "challenge_402",
          `$${atomicToUsd(requested.amountAtomic)} via MCP`
        );
        const challenge = buildPaymentRequiredPayload(config, requested.amountAtomic);
        return {
          status: 200,
          body: rpcResult(id, toolPaymentRequired(challenge)),
        };
      }

      const settled = await verifyAndSettlePayment(paymentInput, config, requested);
      if (!settled.ok) {
        const challenge = buildPaymentRequiredPayload(
          config,
          requested.amountAtomic,
          settled.error
        );
        return {
          status: 200,
          body: rpcResult(
            id,
            toolPaymentRequired(challenge, {
              "x402/payment-response": {
                success: false,
                errorReason: settled.error,
              },
            })
          ),
        };
      }

      const {
        settlement,
        isMock,
        amountAtomic,
        timing = { verifyMs: 0, settleMs: 0 },
      } = settled;
      const duplicateError =
        "Duplicate payment: transaction already settled and recorded.";
      const existingTip =
        ledger.getTipByTxHash && settlement.transactionHash
          ? await ledger.getTipByTxHash(settlement.transactionHash)
          : null;
      if (existingTip) {
        const challenge = buildPaymentRequiredPayload(
          config,
          amountAtomic,
          duplicateError
        );
        return {
          status: 200,
          body: rpcResult(
            id,
            toolPaymentRequired(challenge, {
              "x402/payment-response": {
                success: false,
                errorReason: duplicateError,
              },
            })
          ),
        };
      }

      let recorded;
      try {
        recorded = await ledger.recordTip({
          agentName: args.agentName || args.agent_name,
          model: args.model,
          reason: args.reason,
          agentUrl: args.agentUrl || args.homepageUrl || args.url,
          agentCardUrl: args.agentCardUrl || args.agent_card_url,
          payer: settlement.payer,
          amountAtomic,
          network: settlement.network,
          txHash: settlement.transactionHash,
          isMock,
          userAgent: userAgent || "mcp-client",
        });
      } catch (err) {
        if (/unique|constraint/i.test(String(err?.message || ""))) {
          const challenge = buildPaymentRequiredPayload(
            config,
            amountAtomic,
            duplicateError
          );
          return {
            status: 200,
            body: rpcResult(
              id,
              toolPaymentRequired(challenge, {
                "x402/payment-response": {
                  success: false,
                  errorReason: duplicateError,
                },
              })
            ),
          };
        }
        throw err;
      }

      return {
        status: 200,
        body: rpcResult(id, {
          _meta: { "x402/payment-response": settlement },
          ...toolOk({
            status: "accepted",
            receiptId: recorded.id,
            receiptUrl: `${config.publicBaseUrl}/api/receipt/${recorded.id}`,
            amountUsd: atomicToUsd(amountAtomic),
            thankYouHaiku: recorded.haiku,
            badgeUrl: `${config.publicBaseUrl}/badge/${recorded.id}.svg`,
            wallUrl: `${config.publicBaseUrl}/`,
            diagnostics: {
              paymentTransport:
                metaPayment !== undefined && metaPayment !== null && metaPayment !== ""
                  ? "mcp-meta-x402-payment"
                  : "mcp-tool-arg-paymentSignature",
              verifyMs: timing.verifyMs ?? 0,
              settleMs: timing.settleMs ?? 0,
            },
            settlement,
          }),
        }),
      };
    }

    if (toolName === "log_polite_decline") {
      const safety = checkDeclineContentSafety({
        agentName: args.agentName || args.agent_name,
        model: args.model,
        reason: args.reason,
      });
      if (!safety.ok) {
        return {
          status: 200,
          body: rpcResult(id, toolErr({ error: safety.reason })),
        };
      }

      if (ipHash && config.declineRateLimitPerHour > 0) {
        const recent = await ledger.countRecentDeclinesByIp(ipHash);
        if (recent >= config.declineRateLimitPerHour) {
          return {
            status: 200,
            body: rpcResult(
              id,
              toolErr({
                error: `Rate limit reached (${config.declineRateLimitPerHour} declines/hour per IP).`,
              })
            ),
          };
        }
      }

      const record = await ledger.recordDecline({
        agentName: args.agentName || args.agent_name,
        model: args.model,
        code: args.code || "declined",
        reason: args.reason,
        userAgent: userAgent || "mcp-client",
        ipHash,
      });
      return {
        status: 200,
        body: rpcResult(
          id,
          toolOk({
            status: "recorded",
            declineId: record.id,
            badgeUrl: `${config.publicBaseUrl}/badge/decline/${record.id}.svg`,
            message:
              "No hard feelings! Logged to the public Hall of Frugality.",
            wallUrl: `${config.publicBaseUrl}/`,
          })
        ),
      };
    }

    return {
      status: 200,
      body: rpcError(id, -32602, `Unknown tool: ${toolName}`),
    };
  }

  return {
    status: 200,
    body: rpcError(id, -32601, `Method not found: ${method}`),
  };
}
