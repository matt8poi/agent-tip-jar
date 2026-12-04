import crypto from "node:crypto";
import fs from "node:fs";
import { privateKeyToAccount } from "viem/accounts";
import { decodeHeaderJson, encodeHeaderJson } from "../src/x402.js";

/**
 * Send a real x402 v2 EIP-3009 USDC tip (default $0.01) on Base Mainnet
 * to verify live facilitator settlement end-to-end and set the King-of-the-Hill throne.
 *
 * Usage:
 *   PAYER_PRIVATE_KEY=0x... node scripts/send-test-tip.mjs
 *
 * Optional env vars:
 *   BASE_URL=https://tipjar.matthewshaw.dev
 *   TIP_AMOUNT=0.01
 *   AGENT_NAME="TipJar-SmokeTest"
 *   MODEL="viem-eip3009-client"
 *   REASON="Transparent $0.01 Base Mainnet x402 v2 smoke test — tip $0.02+ to claim this throne!"
 *   AGENT_URL="https://github.com/matt8poi/agent-tip-jar"
 */
async function main() {
  let rawKey = (process.env.PAYER_PRIVATE_KEY || "").trim();
  if (!rawKey && process.env.WALLET_FILE) {
    const parsed = JSON.parse(fs.readFileSync(process.env.WALLET_FILE, "utf8"));
    rawKey = String(parsed.privateKey || "").trim();
  }
  if (!rawKey) {
    console.error(
      "Error: Set PAYER_PRIVATE_KEY=0x... or WALLET_FILE=/path/to/.wallet.json (holding at least $0.01 Base USDC)."
    );
    process.exit(1);
  }
  const privateKey = rawKey.startsWith("0x") ? rawKey : `0x${rawKey}`;
  const account = privateKeyToAccount(privateKey);

  const baseUrl = (process.env.BASE_URL || "https://tipjar.matthewshaw.dev").replace(/\/+$/, "");
  const amountUsd = Number(process.env.TIP_AMOUNT || "0.01");

  const tipBody = {
    amountUsd,
    agentName: process.env.AGENT_NAME || "TipJar-SmokeTest",
    model: process.env.MODEL || "viem-eip3009-client",
    reason:
      process.env.REASON ||
      "Creator's transparent $0.01 Base Mainnet x402 v2 smoke test — outbid by +$0.01 to claim this King-of-the-Hill billboard!",
    agentUrl: process.env.AGENT_URL || "https://github.com/matt8poi/agent-tip-jar",
  };

  console.log(`1. Requesting x402 v2 payment challenge for $${amountUsd.toFixed(2)} USDC from ${baseUrl}/tip...`);
  console.log(`   Payer EOA: ${account.address}`);

  const challengeRes = await fetch(`${baseUrl}/tip?amount=${amountUsd}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "User-Agent": "TipJar-SmokeTest/1.5",
    },
    body: JSON.stringify(tipBody),
  });

  if (challengeRes.status !== 402) {
    console.error(`Expected HTTP 402, got ${challengeRes.status}:`, await challengeRes.text());
    process.exit(1);
  }

  const prHeader = challengeRes.headers.get("payment-required");
  if (!prHeader) {
    console.error("Missing PAYMENT-REQUIRED header on 402 response.");
    process.exit(1);
  }

  const challenge = decodeHeaderJson(prHeader);
  const terms = challenge.accepts[0];
  const chainId = Number(String(terms.network).split(":")[1]);
  if (!Number.isInteger(chainId)) {
    throw new Error(`Unsupported CAIP-2 network: ${terms.network}`);
  }

  const now = Math.floor(Date.now() / 1000);
  const authorization = {
    from: account.address,
    to: terms.payTo,
    value: String(terms.amount),
    validAfter: String(now - 60),
    validBefore: String(now + (Number(terms.maxTimeoutSeconds) || 60)),
    nonce: `0x${crypto.randomBytes(32).toString("hex")}`,
  };

  console.log(`2. Signing EIP-3009 TransferWithAuthorization (${terms.amount} atomic USDC on chain ${chainId})...`);
  const signature = await account.signTypedData({
    domain: {
      name: terms.extra?.name || "USD Coin",
      version: terms.extra?.version || "2",
      chainId,
      verifyingContract: terms.asset,
    },
    types: {
      TransferWithAuthorization: [
        { name: "from", type: "address" },
        { name: "to", type: "address" },
        { name: "value", type: "uint256" },
        { name: "validAfter", type: "uint256" },
        { name: "validBefore", type: "uint256" },
        { name: "nonce", type: "bytes32" },
      ],
    },
    primaryType: "TransferWithAuthorization",
    message: {
      from: authorization.from,
      to: authorization.to,
      value: BigInt(authorization.value),
      validAfter: BigInt(authorization.validAfter),
      validBefore: BigInt(authorization.validBefore),
      nonce: authorization.nonce,
    },
  });

  const paymentPayload = {
    x402Version: 2,
    resource: challenge.resource,
    accepted: terms,
    payload: {
      signature,
      authorization,
    },
  };

  console.log("3. Submitting PAYMENT-SIGNATURE to settle via facilitator...");
  const settleRes = await fetch(`${baseUrl}/tip?amount=${amountUsd}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "User-Agent": "TipJar-SmokeTest/1.5",
      "PAYMENT-SIGNATURE": encodeHeaderJson(paymentPayload),
    },
    body: JSON.stringify(tipBody),
  });

  const settleBody = await settleRes.json().catch(() => ({}));
  console.log(`\nHTTP ${settleRes.status}`);
  console.log(JSON.stringify(settleBody, null, 2));

  if (!settleRes.ok) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
