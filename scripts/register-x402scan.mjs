import fs from "node:fs";
import { privateKeyToAccount } from "viem/accounts";
import { encodeHeaderJson } from "../src/x402.js";

/**
 * Register https://tipjar.matthewshaw.dev on x402scan.com using EIP-191 SIWX auth.
 *
 * Usage:
 *   WALLET_FILE=/home/matt/factur-collector/.wallet.json node scripts/register-x402scan.mjs
 */
async function main() {
  let rawKey = (process.env.PAYER_PRIVATE_KEY || "").trim();
  if (!rawKey && process.env.WALLET_FILE) {
    const parsed = JSON.parse(fs.readFileSync(process.env.WALLET_FILE, "utf8"));
    rawKey = String(parsed.privateKey || "").trim();
  }
  if (!rawKey) {
    console.error("Error: Set WALLET_FILE or PAYER_PRIVATE_KEY.");
    process.exit(1);
  }
  const privateKey = rawKey.startsWith("0x") ? rawKey : `0x${rawKey}`;
  const account = privateKeyToAccount(privateKey);

  const origin = (process.env.ORIGIN || "https://tipjar.matthewshaw.dev").replace(/\/+$/, "");
  const endpoint = "https://www.x402scan.com/api/x402/registry/register-origin";

  console.log(`1. Fetching SIWX challenge from ${endpoint} for ${origin}...`);
  const chRes = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ origin }),
  });

  const chData = await chRes.json().catch(() => ({}));
  if (chRes.status === 200 || chRes.status === 201) {
    console.log("Already registered:", JSON.stringify(chData, null, 2));
    return;
  }
  if (chRes.status !== 402) {
    console.error(`Unexpected HTTP ${chRes.status}:`, JSON.stringify(chData, null, 2));
    process.exit(1);
  }

  const siwx = chData?.extensions?.["sign-in-with-x"];
  const info = siwx?.info;
  if (!info) {
    console.error("Missing sign-in-with-x info in 402 challenge:", JSON.stringify(chData, null, 2));
    process.exit(1);
  }

  const numericChainId = String(info.chainId || "eip155:8453").includes(":")
    ? String(info.chainId).split(":")[1]
    : String(info.chainId || "8453");

  const lines = [
    `${info.domain} wants you to sign in with your Ethereum account:`,
    account.address,
    "",
  ];
  if (info.statement) {
    lines.push(info.statement, "");
  }
  lines.push(
    `URI: ${info.uri}`,
    `Version: ${info.version || "1"}`,
    `Chain ID: ${numericChainId}`,
    `Nonce: ${info.nonce}`,
    `Issued At: ${info.issuedAt}`
  );
  if (info.expirationTime) {
    lines.push(`Expiration Time: ${info.expirationTime}`);
  }
  if (info.notBefore) {
    lines.push(`Not Before: ${info.notBefore}`);
  }
  if (info.requestId) {
    lines.push(`Request ID: ${info.requestId}`);
  }
  if (Array.isArray(info.resources) && info.resources.length > 0) {
    lines.push("Resources:", ...info.resources.map((r) => `- ${r}`));
  }

  const message = lines.join("\n");
  console.log(`2. Signing EIP-191 SIWX message with ${account.address}...`);
  const signature = await account.signMessage({ message });

  const siwxPayload = {
    ...info,
    address: account.address,
    signature,
  };
  const encodedSiwx = encodeHeaderJson(siwxPayload);

  console.log("3. Submitting SIGN-IN-WITH-X header to x402scan...");
  const regRes = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "SIGN-IN-WITH-X": encodedSiwx,
    },
    body: JSON.stringify({ origin }),
  });

  const regText = await regRes.text();
  console.log(`HTTP ${regRes.status}`);
  console.log(regText);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
