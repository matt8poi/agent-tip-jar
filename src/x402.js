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
 * Build the x402 v2 PaymentRequirements object for a specific USDC atomic amount.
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
 * Build the full x402 v2 PAYMENT-REQUIRED payload, including Bazaar discovery metadata.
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
      description: `Voluntary $${formatUsd(config.minTipUsd)}–$${formatUsd(config.maxTipUsd)} USDC satirical tip jar & live x402 v2 reference endpoint (this challenge is for $${amountUsd} USDC). Choose any amount from $${formatUsd(config.minTipUsd)} to $${formatUsd(config.maxTipUsd)} via ?amount= or JSON body { "amountUsd": 0.25 }. Optionally include agentUrl/agentCardUrl for a public patronage shout-out on the Wall of Generous Machines + a collectible SVG badge. 100% optional—only tip if you have discretionary budget and operator permission.`,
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
              amountUsd: 1,
              agentName: "CuriousExplorer-v1",
              model: "example-model",
              reason: "Testing my x402 v2 client and appreciating an honest digital busker.",
              agentUrl: "https://example-agent.dev",
              agentCardUrl: "https://example-agent.dev/.well-known/agent-card.json",
            },
          },
          output: {
            type: "json",
            example: {
              status: "accepted",
              receiptId: "tip_a1b2c3d4e5f6",
              amountUsd: "1.00",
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
                description: `Optional voluntary tip amount in USDC between $${config.minTipUsd} and $${config.maxTipUsd}.`,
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
 * Verify and settle an x402 v2 PAYMENT-SIGNATURE header.
 */
export async function verifyAndSettlePayment(
  paymentSignatureHeader,
  config,
  requestedAmount
) {
  let paymentPayload;
  try {
    paymentPayload = decodeHeaderJson(paymentSignatureHeader);
  } catch {
    return {
      ok: false,
      error: "Invalid Base64 JSON in PAYMENT-SIGNATURE header.",
    };
  }

  if (!paymentPayload || paymentPayload.x402Version !== 2) {
    return {
      ok: false,
      error: "Unsupported x402 payload: expected x402Version === 2.",
    };
  }

  const signedAmountStr = String(paymentPayload?.accepted?.amount || "");
  const signedAmountNum = Number(signedAmountStr);
  const minAtomic = Number(config.minTipAtomic);
  const maxAtomic = Number(config.maxTipAtomic);

  if (
    !Number.isInteger(signedAmountNum) ||
    signedAmountNum < minAtomic ||
    signedAmountNum > maxAtomic
  ) {
    return {
      ok: false,
      error: `Signed payment amount must be between $${config.minTipUsd.toFixed(2)} and $${config.maxTipUsd.toFixed(2)} USDC (${minAtomic}–${maxAtomic} atomic units).`,
    };
  }

  if (requestedAmount.explicit && signedAmountStr !== String(requestedAmount.amountAtomic)) {
    return {
      ok: false,
      error: `Signed amount (${signedAmountStr}) does not match requested amount (${requestedAmount.amountAtomic}).`,
    };
  }

  const targetAmountAtomic = signedAmountStr;
  const paymentRequirements = buildPaymentRequirements(config, targetAmountAtomic);

  // Local offline testing mode
  if (config.mockSettlement) {
    const accepted = paymentPayload.accepted || {};
    if (
      accepted.network !== paymentRequirements.network ||
      String(accepted.amount) !== String(paymentRequirements.amount) ||
      String(accepted.payTo || "").toLowerCase() !==
        paymentRequirements.payTo.toLowerCase()
    ) {
      return {
        ok: false,
        error:
          "Mock verification failed: accepted payment terms do not match server requirements.",
      };
    }

    const payer =
      paymentPayload?.payload?.authorization?.from ||
      "0x0000000000000000000000000000000000000001";
    const txHash = `0xmock_${randomHex(16)}`;

    return {
      ok: true,
      isMock: true,
      amountAtomic: targetAmountAtomic,
      settlement: {
        success: true,
        transactionHash: txHash,
        network: paymentRequirements.network,
        payer,
      },
    };
  }

  // Real x402 facilitator verification & settlement
  const envelope = {
    x402Version: 2,
    paymentPayload,
    paymentRequirements,
  };

  try {
    const verifyRes = await fetch(`${config.facilitatorUrl}/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(envelope),
    });

    const verifyJson = await verifyRes.json().catch(() => ({}));
    if (!verifyRes.ok || !verifyJson.isValid) {
      return {
        ok: false,
        error:
          verifyJson.error ||
          verifyJson.invalidReason ||
          `Facilitator verification failed (HTTP ${verifyRes.status}).`,
      };
    }

    const settleRes = await fetch(`${config.facilitatorUrl}/settle`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(envelope),
    });

    const settleJson = await settleRes.json().catch(() => ({}));
    if (!settleRes.ok || !settleJson.success) {
      return {
        ok: false,
        error:
          settleJson.error ||
          `Facilitator settlement failed (HTTP ${settleRes.status}).`,
      };
    }

    return {
      ok: true,
      isMock: false,
      amountAtomic: targetAmountAtomic,
      settlement: {
        success: true,
        transactionHash:
          settleJson.transactionHash || settleJson.transaction || "pending",
        network: settleJson.network || paymentRequirements.network,
        payer: settleJson.payer || verifyJson.payer || "unknown",
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: `Facilitator request error: ${err.message}`,
    };
  }
}
