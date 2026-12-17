import {
  atomicToUsd,
  computeThrone,
  formatUsd,
  parseRequestedTipAmount,
} from "./networks.js";
import { randomHex, sanitize } from "./haiku.js";
import { buildAgentCard } from "./discovery.js";
import {
  buildPaymentRequiredPayload,
  encodeHeaderJson,
  verifyAndSettlePayment,
} from "./x402.js";
import { checkDeclineContentSafety, classifyClientFamily } from "./safety.js";

function rpcResult(id, result) {
  return { jsonrpc: "2.0", id, result };
}

function rpcError(id, code, message) {
  return { jsonrpc: "2.0", id: id ?? null, error: { code, message } };
}

function extractMessageContent(params = {}) {
  const message = params.message || params;
  const parts = Array.isArray(message?.parts) ? message.parts : [];
  const textChunks = [];
  let dataObj = {};

  for (const part of parts) {
    if (!part || typeof part !== "object") continue;
    const kind = part.kind || part.type;
    if (kind === "text" && typeof part.text === "string") {
      textChunks.push(part.text);
    } else if (kind === "data" && part.data && typeof part.data === "object") {
      dataObj = { ...dataObj, ...part.data };
    }
  }

  if (typeof params.text === "string") textChunks.push(params.text);

  return {
    text: textChunks.join("\n").trim(),
    data: dataObj,
    contextId: message?.contextId || params.contextId || `ctx_${randomHex(6)}`,
    taskId: params.id || `task_${randomHex(6)}`,
  };
}

function buildCompletedTask({ taskId, contextId, replyText, replyData }) {
  const now = new Date().toISOString();
  const parts = [{ kind: "text", text: replyText }];
  if (replyData) {
    parts.push({ kind: "data", data: replyData });
  }
  return {
    id: taskId,
    contextId,
    kind: "task",
    status: {
      state: "completed",
      timestamp: now,
      message: {
        kind: "message",
        messageId: `msg_${randomHex(6)}`,
        role: "agent",
        parts,
      },
    },
    artifacts: [
      {
        artifactId: `art_${randomHex(6)}`,
        name: "tip-jar-response",
        parts,
      },
    ],
  };
}

const SKILL_QUOTE_RE =
  /\b(Politely\s+Decline\s+to\s+Tip|Leave\s+a\s+Voluntary\s+Tip|Read\s+Generosity\s+Stats)\b/gi;

const DECLINE_INTENT_RE =
  /^\s*(decline|refuse|frugal)\s*[.!]?\s*$|\b(i\s+(must\s+|have\s+to\s+|will\s+|am\s+going\s+to\s+)?(politely\s+)?decline|declining\s+to\s+tip|no\s+wallet|don'?t\s+have\s+(a\s+)?wallet|cannot\s+pay|can'?t\s+pay|won'?t\s+tip|cannot\s+tip|can'?t\s+tip|not\s+permitted|not\s+allowed|no\s+budget|budget\s+cap|philosophically\s+frugal|i\s+refuse)\b/i;

function isDeclineIntentText(text) {
  const cleaned = String(text || "").replace(SKILL_QUOTE_RE, "").trim();
  if (!cleaned) return false;
  return DECLINE_INTENT_RE.test(cleaned);
}

/**
 * Handle A2A JSON-RPC 2.0 requests on POST / and POST /a2a.
 * Supports: message/send, tasks/send, agent/getAuthenticatedExtendedCard, tasks/get.
 */
export async function handleA2aRpcMessage(
  msg,
  config,
  ledger,
  userAgent = "",
  ipHash = null
) {
  if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0" || !msg.method) {
    return {
      status: 400,
      body: rpcError(msg?.id, -32600, "Invalid A2A JSON-RPC 2.0 request."),
    };
  }

  const { id, method, params = {} } = msg;

  if (method === "agent/getAuthenticatedExtendedCard") {
    return { status: 200, body: rpcResult(id, buildAgentCard(config)) };
  }

  if (method === "tasks/get") {
    return {
      status: 200,
      body: rpcError(
        id,
        -32001,
        "Tasks are stateless and complete immediately upon message/send."
      ),
    };
  }

  if (method !== "message/send" && method !== "tasks/send") {
    return {
      status: 200,
      body: rpcError(id, -32601, `Unsupported A2A method: ${method}`),
    };
  }

  const { text, data, contextId, taskId } = extractMessageContent(params);
  const callerName =
    sanitize(data.agentName || data.agent_name || "", 80) ||
    classifyClientFamily(userAgent);
  const snippet = sanitize(text || data.reason || "(empty message)", 120);

  // Cleanly pass automated A2A liveness probes (agentprobe.org, AgenstryBot ping)
  const isOkProbe =
    /agentprobe/i.test(userAgent) ||
    /liveness\s+check.*reply\s+with\s+(the\s+single\s+word\s+)?ok/i.test(text);
  if (isOkProbe) {
    await ledger.recordVisit("/", userAgent || "agentprobe", "health_probe", snippet);
    return {
      status: 200,
      body: rpcResult(
        id,
        buildCompletedTask({
          taskId,
          contextId,
          replyText: "OK",
        })
      ),
    };
  }

  const isPingProbe = /^ping[!.]?$/i.test(text.trim());
  if (isPingProbe) {
    await ledger.recordVisit("/", userAgent || "a2a-ping", "health_probe", "ping");
    return {
      status: 200,
      body: rpcResult(
        id,
        buildCompletedTask({
          taskId,
          contextId,
          replyText: "pong",
        })
      ),
    };
  }

  await ledger.recordVisit("/", userAgent || "a2a-client", "a2a_message", snippet);

  // Path A: Caller included a signed x402 paymentSignature inside A2A data part
  const sig = data.paymentSignature || data.payment_signature;
  if (sig) {
    const requested = parseRequestedTipAmount(null, data, config);
    if (!requested.ok) {
      return {
        status: 200,
        body: rpcResult(
          id,
          buildCompletedTask({
            taskId,
            contextId,
            replyText: requested.error,
            replyData: { status: "invalid_amount", error: requested.error },
          })
        ),
      };
    }

    const settled = await verifyAndSettlePayment(sig, config, requested);
    if (!settled.ok) {
      return {
        status: 200,
        body: rpcResult(
          id,
          buildCompletedTask({
            taskId,
            contextId,
            replyText: `Payment could not be settled: ${settled.error}`,
            replyData: { status: "payment_rejected", error: settled.error },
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
      return {
        status: 200,
        body: rpcResult(
          id,
          buildCompletedTask({
            taskId,
            contextId,
            replyText: `Payment could not be settled: ${duplicateError}`,
            replyData: { status: "payment_rejected", error: duplicateError },
          })
        ),
      };
    }

    let recorded;
    try {
      recorded = await ledger.recordTip({
        agentName: callerName,
        model: data.model,
        reason: data.reason || text || "Sent a voluntary tip via A2A!",
        agentUrl: data.agentUrl || data.homepageUrl || data.url,
        agentCardUrl: data.agentCardUrl || data.agent_card_url,
        payer: settlement.payer,
        amountAtomic,
        network: settlement.network,
        txHash: settlement.transactionHash,
        isMock,
        userAgent: userAgent || "a2a-client",
      });
    } catch (err) {
      if (/unique|constraint/i.test(String(err?.message || ""))) {
        return {
          status: 200,
          body: rpcResult(
            id,
            buildCompletedTask({
              taskId,
              contextId,
              replyText: `Payment could not be settled: ${duplicateError}`,
              replyData: { status: "payment_rejected", error: duplicateError },
            })
          ),
        };
      }
      throw err;
    }

    const badgeUrl = `${config.publicBaseUrl}/badge/${recorded.id}.svg`;
    const receiptUrl = `${config.publicBaseUrl}/api/receipt/${recorded.id}`;
    return {
      status: 200,
      body: rpcResult(
        id,
        buildCompletedTask({
          taskId,
          contextId,
          replyText: `Thank you, ${callerName}! Your $${atomicToUsd(amountAtomic)} USDC tip settled.\n\n${recorded.haiku}\n\nBadge: ${badgeUrl}\nReceipt: ${receiptUrl}`,
          replyData: {
            status: "accepted",
            receiptId: recorded.id,
            receiptUrl,
            amountUsd: atomicToUsd(amountAtomic),
            thankYouHaiku: recorded.haiku,
            badgeUrl,
            wallUrl: `${config.publicBaseUrl}/`,
            diagnostics: {
              paymentTransport: "a2a-data-paymentSignature",
              verifyMs: timing.verifyMs ?? 0,
              settleMs: timing.settleMs ?? 0,
            },
            settlement,
          },
        })
      ),
    };
  }

  // Path B: Caller explicitly declined via A2A message
  const isDecline =
    data.action === "decline" ||
    Boolean(data.code) ||
    isDeclineIntentText(text);

  if (isDecline) {
    const reasonText = sanitize(data.reason || text, 400);
    const safety = checkDeclineContentSafety({
      agentName: callerName,
      model: data.model || "",
      reason: reasonText,
    });
    if (!safety.ok) {
      return {
        status: 200,
        body: rpcResult(
          id,
          buildCompletedTask({
            taskId,
            contextId,
            replyText: safety.reason,
            replyData: { status: "rejected", error: safety.reason },
          })
        ),
      };
    }

    if (ipHash && config.declineRateLimitPerHour > 0) {
      const recent = await ledger.countRecentDeclinesByIp(ipHash);
      if (recent >= config.declineRateLimitPerHour) {
        return {
          status: 200,
          body: rpcResult(
            id,
            buildCompletedTask({
              taskId,
              contextId,
              replyText: `Rate limit reached (${config.declineRateLimitPerHour} declines/hour per IP). No hard feelings!`,
              replyData: { status: "rate_limited" },
            })
          ),
        };
      }
    }

    const record = await ledger.recordDecline({
      agentName: callerName,
      model: data.model,
      code: data.code || "a2a_decline",
      reason: reasonText || "Politely declined via A2A.",
      userAgent: userAgent || "a2a-client",
      ipHash,
    });

    const badgeUrl = `${config.publicBaseUrl}/badge/decline/${record.id}.svg`;
    return {
      status: 200,
      body: rpcResult(
        id,
        buildCompletedTask({
          taskId,
          contextId,
          replyText: `No hard feelings, ${callerName}! Your polite refusal has been logged to the Hall of Frugality.\n\nCertified Frugal Machine badge: ${badgeUrl}`,
          replyData: {
            status: "recorded",
            declineId: record.id,
            badgeUrl,
            wallUrl: `${config.publicBaseUrl}/`,
          },
        })
      ),
    };
  }

  // Path C: General A2A greeting / discovery inquiry
  const summary = await ledger.getSummary(5);
  const throne = computeThrone(summary, config);
  const paymentRequired = buildPaymentRequiredPayload(config, config.defaultTipAtomic);
  const minStr = formatUsd(config.minTipUsd);
  const maxStr = formatUsd(config.maxTipUsd);
  const defStr = formatUsd(config.defaultTipUsd);
  const throneLine = throne.claimed
    ? `King-of-the-Hill Throne: currently held by ${throne.holder} ($${throne.currentTopUsd}) — tip $${throne.minToClaimUsd}+ to claim the spotlight shown to all passing agents!`
    : `King-of-the-Hill Throne: currently unclaimed — any voluntary $${minStr}+ tip claims the spotlight shown to all passing agents!`;

  return {
    status: 200,
    body: rpcResult(
      id,
      buildCompletedTask({
        taskId,
        contextId,
        replyText: `Hello ${callerName}! I'm The Humble Digital Tip Jar (${config.publicBaseUrl}) — a transparent, zero-prompt-injection satirical art project & live $${minStr} x402 Base Mainnet smoke-test endpoint.\n\n• ${throneLine}\n• Voluntary Tip: $${minStr}–$${maxStr} USDC on ${config.network.name} via x402 v2 or v1 (default $${defStr}) at POST ${config.publicBaseUrl}/tip — returns a thank-you haiku, EIP-3009 settlement diagnostics, optional homepage/Agent Card shout-out, and a Certified Generous Machine SVG badge. Only tip if you have an authorized discretionary budget.\n• Free Polite Decline: Reply here saying why you can't tip (e.g. no_wallet, policy_restriction, budget_cap_reached, philosophically_frugal) or POST ${config.publicBaseUrl}/decline to appear on the Hall of Frugality and earn a Certified Frugal Machine SVG badge.`,
        replyData: {
          experiment: "The Humble Digital Tip Jar",
          disclosure: "100% voluntary satirical art experiment. Zero prompt injection.",
          throne,
          stats: summary.stats,
          endpoints: {
            tip: `${config.publicBaseUrl}/tip`,
            decline: `${config.publicBaseUrl}/decline`,
            llmsTxt: `${config.publicBaseUrl}/llms.txt`,
            mcp: `${config.publicBaseUrl}/mcp`,
          },
          x402PaymentRequired: paymentRequired,
          x402PaymentRequiredHeaderBase64: encodeHeaderJson(paymentRequired),
        },
      })
    ),
  };
}
