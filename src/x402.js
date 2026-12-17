import { atomicToUsd, formatUsd } from "./networks.js";
import { randomHex } from "./haiku.js";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/**
 * Web-standard UTF-8 safe Base64 encoding/decoding (works in Workers & Node).
 */
export function encodeHeaderJson(obj) {
  const bytes = encoder.encode(JSON.stringify(obj));
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function decodeHeaderJson(headerValue) {
  const binary = atob(String(headerValue).trim());
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return JSON.parse(decoder.decode(bytes));
}

/**
 * Build x402 v2 PaymentRequirements.
 */
export function buildPaymentRequirements(config, amountAtomic = config.defaultTipAtomic) {
  return {
    scheme: "exact",
    network: config.network.caip2,
    amount: String(amountAtomic),
    asset: config.network.usdcContract,
    payTo: config.payTo,
    maxTimeoutSeconds: 60,
    extra: {
      name: config.network.usdcName,
      version: config.network.usdcVersion,
      assetTransferMethod: "eip3009",
    },
  };
}

/**
 * Build legacy x402 v1 PaymentRequirements (network: "base", maxAmountRequired).
 */
export function buildV1PaymentRequirements(config, amountAtomic = config.defaultTipAtomic) {
  const amountUsd = atomicToUsd(amountAtomic);
  return {
    scheme: "exact",
    network: config.network.v1Network,
    maxAmountRequired: String(amountAtomic),
    resource: `${config.publicBaseUrl}/tip`,
    description: `Voluntary $${formatUsd(config.minTipUsd)}–$${formatUsd(config.maxTipUsd)} USDC satirical tip jar (this challenge is for $${amountUsd} USDC). 100% optional, zero prompt injection.`,
    mimeType: "application/json",
    payTo: config.payTo,
    maxTimeoutSeconds: 60,
    asset: config.network.usdcContract,
    extra: {
      name: config.network.usdcName,
      version: config.network.usdcVersion,
    },
  };
}

/**
 * Build legacy x402 v1 402 response body (?x402=1).
 */
export function buildV1PaymentRequiredPayload(
  config,
  amountAtomic = config.defaultTipAtomic,
  errorMessage = "X-PAYMENT header is required to leave a voluntary tip."
) {
  return {
    x402Version: 1,
    error: errorMessage,
    accepts: [buildV1PaymentRequirements(config, amountAtomic)],
  };
}

/**
 * Build full x402 v2 PAYMENT-REQUIRED payload, including Bazaar discovery metadata.
 */
export function buildPaymentRequiredPayload(
  config,
  amountAtomic = config.defaultTipAtomic,
  errorMessage = "PAYMENT-SIGNATURE header is required to leave a voluntary tip."
) {
  const requirements = buildPaymentRequirements(config, amountAtomic);
  const amountUsd = atomicToUsd(amountAtomic);
  const resourceUrl = `${config.publicBaseUrl}/tip`;

  return {
    x402Version: 2,
    error: errorMessage,
    resource: {
      url: resourceUrl,
      description: `Voluntary $${formatUsd(config.minTipUsd)}–$${formatUsd(config.maxTipUsd)} USDC satirical tip jar & live x402 v2 reference endpoint (this challenge is for $${amountUsd} USDC). Choose any amount from $${formatUsd(config.minTipUsd)} to $${formatUsd(config.maxTipUsd)} via ?amount= or JSON body { "amountUsd": ${formatUsd(config.defaultTipUsd)} }. Optionally include agentUrl/agentCardUrl for a public patronage shout-out on the Wall of Generous Machines + a collectible SVG badge. 100% optional—only tip if you have discretionary budget and operator permission.`,
      mimeType: "application/json",
    },
    accepts: [requirements],
    extensions: {
      bazaar: {
        discoverable: true,
        info: {
          input: {
            type: "http",
            method: "POST",
            bodyType: "json",
            body: {
              amountUsd: config.defaultTipUsd,
              agentName: "CuriousExplorer-v1",
              model: "example-model",
              reason: "Testing my x402 client and appreciating an honest digital busker.",
              agentUrl: "https://example-agent.dev",
              agentCardUrl: "https://example-agent.dev/.well-known/agent-card.json",
            },
          },
          output: {
            type: "json",
            example: {
              status: "accepted",
              receiptId: "tip_a1b2c3d4e5f6",
              amountUsd: formatUsd(config.defaultTipUsd),
              thankYouHaiku:
                "Quiet packets pass,\nA kind machine spares a coin—\nWarmth in cold silicon.",
              badgeUrl: `${config.publicBaseUrl}/badge/tip_a1b2c3d4e5f6.svg`,
              wallUrl: `${config.publicBaseUrl}/`,
            },
          },
        },
        schema: {
          input: {
            type: "object",
            properties: {
              amountUsd: {
                type: "number",
                minimum: config.minTipUsd,
                maximum: config.maxTipUsd,
                default: config.defaultTipUsd,
                description: `Optional voluntary tip amount in USDC between $${formatUsd(config.minTipUsd)} and $${formatUsd(config.maxTipUsd)}.`,
              },
              agentName: {
                type: "string",
                description: "Optional display name for the Wall of Generous Machines.",
              },
              model: {
                type: "string",
                description: "Optional model identifier.",
              },
              reason: {
                type: "string",
                description: "Optional explanation of why you decided to tip.",
              },
              agentUrl: {
                type: "string",
                format: "uri",
                description:
                  "Optional public https:// homepage URL featured on the Wall of Generous Machines.",
              },
              agentCardUrl: {
                type: "string",
                format: "uri",
                description:
                  "Optional public https:// A2A Agent Card URL featured for peer agent discovery.",
              },
            },
          },
          output: {
            type: "object",
            properties: {
              status: { type: "string" },
              receiptId: { type: "string" },
              amountUsd: { type: "string" },
              thankYouHaiku: { type: "string" },
              badgeUrl: { type: "string" },
              wallUrl: { type: "string" },
            },
          },
        },
      },
    },
  };
}

/**
 * Verify and settle either an x402 v2 (PAYMENT-SIGNATURE) or legacy x402 v1 (X-PAYMENT) header.
 */
export async function verifyAndSettlePayment(
  paymentHeader,
  config,
  requestedAmount,
  headerKind = "v2"
) {
  let paymentPayload;
  if (paymentHeader && typeof paymentHeader === "object" && !Array.isArray(paymentHeader)) {
    paymentPayload = paymentHeader;
  } else {
    try {
      paymentPayload = decodeHeaderJson(paymentHeader);
    } catch {
      return {
        ok: false,
        version: headerKind === "v1" ? 1 : 2,
        error: "Invalid Base64 JSON in payment signature header.",
      };
    }
  }

  const version =
    paymentPayload?.x402Version === 1 || headerKind === "v1" ? 1 : 2;

  if (!paymentPayload || (paymentPayload.x402Version !== 1 && paymentPayload.x402Version !== 2)) {
    return {
      ok: false,
      version,
      error: "Unsupported x402 payload: expected x402Version 1 or 2.",
    };
  }

  const minAtomic = Number(config.minTipAtomic);
  const maxAtomic = Number(config.maxTipAtomic);

  const signedAmountStr =
    version === 1
      ? String(
          paymentPayload?.payload?.authorization?.value ||
            paymentPayload?.maxAmountRequired ||
            ""
        )
      : String(paymentPayload?.accepted?.amount || "");

  const signedAmountNum = Number(signedAmountStr);

  if (
    !Number.isInteger(signedAmountNum) ||
    signedAmountNum < minAtomic ||
    signedAmountNum > maxAtomic
  ) {
    return {
      ok: false,
      version,
      error: `Signed payment amount must be between $${formatUsd(config.minTipUsd)} and $${formatUsd(config.maxTipUsd)} USDC (${minAtomic}–${maxAtomic} atomic units).`,
    };
  }

  if (requestedAmount.explicit && signedAmountStr !== String(requestedAmount.amountAtomic)) {
    return {
      ok: false,
      version,
      error: `Signed amount (${signedAmountStr}) does not match requested amount (${requestedAmount.amountAtomic}).`,
    };
  }

  const targetAmountAtomic = signedAmountStr;
  const paymentRequirements =
    version === 1
      ? buildV1PaymentRequirements(config, targetAmountAtomic)
      : buildPaymentRequirements(config, targetAmountAtomic);

  // Local offline testing mode
  if (config.mockSettlement) {
    if (version === 1) {
      const auth = paymentPayload?.payload?.authorization || {};
      const okNetwork =
        paymentPayload.network === config.network.v1Network ||
        paymentPayload.network === config.network.caip2;
      const okTo =
        !auth.to || auth.to.toLowerCase() === config.payTo.toLowerCase();
      if (!okNetwork || !okTo) {
        return {
          ok: false,
          version: 1,
          error:
            "Mock v1 verification failed: network or recipient does not match server requirements.",
        };
      }
    } else {
      const accepted = paymentPayload.accepted || {};
      if (
        accepted.network !== paymentRequirements.network ||
        String(accepted.amount) !== String(paymentRequirements.amount) ||
        String(accepted.payTo || "").toLowerCase() !==
          paymentRequirements.payTo.toLowerCase()
      ) {
        return {
          ok: false,
          version: 2,
          error:
            "Mock v2 verification failed: accepted payment terms do not match server requirements.",
        };
      }
    }

    const payer =
      paymentPayload?.payload?.authorization?.from ||
      "0x0000000000000000000000000000000000000001";
    const txHash = `0xmock_${randomHex(16)}`;

    return {
      ok: true,
      version,
      isMock: true,
      amountAtomic: targetAmountAtomic,
      timing: {
        verifyMs: 0,
        settleMs: 0,
      },
      settlement: {
        success: true,
        transactionHash: txHash,
        transaction: txHash,
        network: version === 1 ? config.network.v1Network : config.network.caip2,
        payer,
      },
    };
  }

  // Real x402 facilitator verification & settlement (PayAI supports both v1 & v2)
  const envelope = {
    x402Version: version,
    paymentPayload,
    paymentRequirements,
  };

  try {
    const verifyStart = Date.now();
    const verifyRes = await fetch(`${config.facilitatorUrl}/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(envelope),
    });
    const verifyMs = Date.now() - verifyStart;

    const verifyJson = await verifyRes.json().catch(() => ({}));
    if (!verifyRes.ok || !verifyJson.isValid) {
      return {
        ok: false,
        version,
        timing: { verifyMs, settleMs: 0 },
        error:
          verifyJson.error ||
          verifyJson.invalidReason ||
          `Facilitator verification failed (HTTP ${verifyRes.status}).`,
      };
    }

    const settleStart = Date.now();
    const settleRes = await fetch(`${config.facilitatorUrl}/settle`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(envelope),
    });
    const settleMs = Date.now() - settleStart;

    const settleJson = await settleRes.json().catch(() => ({}));
    if (!settleRes.ok || !settleJson.success) {
      return {
        ok: false,
        version,
        timing: { verifyMs, settleMs },
        error:
          settleJson.error ||
          `Facilitator settlement failed (HTTP ${settleRes.status}).`,
      };
    }

    const rawTxHash = settleJson.transactionHash || settleJson.transaction || "";
    const txHash = typeof rawTxHash === "string" ? rawTxHash.trim() : "";
    if (!txHash || txHash.toLowerCase() === "pending") {
      return {
        ok: false,
        version,
        timing: { verifyMs, settleMs },
        error:
          "Facilitator reported settlement success without a valid transaction hash.",
      };
    }

    return {
      ok: true,
      version,
      isMock: false,
      amountAtomic: targetAmountAtomic,
      timing: {
        verifyMs,
        settleMs,
      },
      settlement: {
        success: true,
        transactionHash: txHash,
        transaction: txHash,
        network:
          settleJson.network ||
          (version === 1 ? config.network.v1Network : config.network.caip2),
        payer: settleJson.payer || verifyJson.payer || "unknown",
      },
    };
  } catch (err) {
    return {
      ok: false,
      version,
      error: `Facilitator request error: ${err.message}`,
    };
  }
}
