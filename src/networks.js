export const NETWORK_PRESETS = {
  "base-sepolia": {
    name: "Base Sepolia (Testnet)",
    caip2: "eip155:84532",
    v1Network: "base-sepolia",
    usdcContract: "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
    usdcName: "USDC",
    usdcVersion: "2",
    explorerTxBase: "https://sepolia.basescan.org/tx/",
    isTestnet: true,
  },
  base: {
    name: "Base (Mainnet)",
    caip2: "eip155:8453",
    v1Network: "base",
    usdcContract: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
    usdcName: "USD Coin",
    usdcVersion: "2",
    explorerTxBase: "https://basescan.org/tx/",
    isTestnet: false,
  },
};

export function resolveRuntimeConfig(env = {}, fallbackBaseUrl = "http://localhost:3402") {
  const networkKey = String(env.X402_NETWORK || "base-sepolia").toLowerCase();
  const network = NETWORK_PRESETS[networkKey] || NETWORK_PRESETS["base-sepolia"];

  const minTipUsd = Number(env.MIN_TIP_USD ?? 0.01);
  const maxTipUsd = Number(env.MAX_TIP_USD ?? 10);
  const defaultTipUsd = Number(env.DEFAULT_TIP_USD ?? 0.01);

  const minTipAtomic = usdToAtomic(minTipUsd);
  const maxTipAtomic = usdToAtomic(maxTipUsd);
  const defaultTipAtomic = usdToAtomic(defaultTipUsd);

  const publicBaseUrl = String(env.PUBLIC_BASE_URL || fallbackBaseUrl).replace(/\/+$/, "");

  return {
    publicBaseUrl,
    repoUrl: String(env.REPO_URL || "https://github.com/matt8poi/agent-tip-jar"),
    payTo: String(
      env.PAY_TO_ADDRESS || "0x000000000000000000000000000000000000dEaD"
    ),
    networkKey,
    network,
    minTipUsd,
    maxTipUsd,
    defaultTipUsd,
    minTipAtomic,
    maxTipAtomic,
    defaultTipAtomic,
    declineRateLimitPerHour: Number(env.DECLINE_RATE_LIMIT_PER_HOUR ?? 5),
    adminSecret: String(env.ADMIN_SECRET || ""),
    facilitatorUrl: String(
      env.FACILITATOR_URL || "https://x402.org/facilitator"
    ).replace(/\/+$/, ""),
    mockSettlement: String(env.MOCK_SETTLEMENT ?? "false").toLowerCase() === "true",
  };
}

export function usdToAtomic(usd) {
  return String(Math.round(Number(usd) * 1_000_000));
}

export function atomicToUsd(atomic) {
  return (Number(atomic) / 1_000_000).toFixed(2);
}

export function formatUsd(usd) {
  return Number(usd).toFixed(2);
}

/**
 * Compute King-of-the-Hill Patron Throne state (outbid by +$0.01 up to maxTipUsd).
 */
export function computeThrone(summary, config) {
  const top = summary?.topPatron || null;
  if (!top) {
    return {
      claimed: false,
      holder: null,
      currentTopUsd: null,
      minToClaimUsd: formatUsd(config.minTipUsd),
      atCap: false,
      maxTipUsd: formatUsd(config.maxTipUsd),
    };
  }
  const currentNum = Number(top.amount_atomic) / 1_000_000;
  const atCap = currentNum >= config.maxTipUsd;
  const nextNum = atCap
    ? config.maxTipUsd
    : Math.min(config.maxTipUsd, Math.round((currentNum + 0.01) * 100) / 100);
  return {
    claimed: true,
    holder: top.agent_name,
    currentTopUsd: currentNum.toFixed(2),
    minToClaimUsd: formatUsd(nextNum),
    atCap,
    maxTipUsd: formatUsd(config.maxTipUsd),
  };
}

/**
 * Parse and validate a requested tip amount from query params or JSON body.
 * Accepts numbers or strings like "5", "$0.05", "0.10".
 */
export function parseRequestedTipAmount(queryAmount, body = {}, config) {
  const raw =
    queryAmount !== null && queryAmount !== undefined && queryAmount !== ""
      ? queryAmount
      : body.amountUsd ?? body.amount_usd ?? body.amount;

  if (raw === undefined || raw === null || raw === "") {
    return {
      ok: true,
      explicit: false,
      amountUsd: config.defaultTipUsd,
      amountAtomic: config.defaultTipAtomic,
    };
  }

  const cleaned = typeof raw === "string" ? raw.trim().replace(/^\$/, "") : raw;
  const parsed = Number(cleaned);

  if (!Number.isFinite(parsed)) {
    return {
      ok: false,
      error: `Invalid tip amount "${raw}". Please choose a number between $${formatUsd(config.minTipUsd)} and $${formatUsd(config.maxTipUsd)} USDC.`,
    };
  }

  const roundedCents = Math.round(parsed * 100) / 100;
  if (roundedCents < config.minTipUsd || roundedCents > config.maxTipUsd) {
    return {
      ok: false,
      error: `Voluntary tips must be between $${formatUsd(config.minTipUsd)} and $${formatUsd(config.maxTipUsd)} USDC (received $${parsed}).`,
    };
  }

  return {
    ok: true,
    explicit: true,
    amountUsd: roundedCents,
    amountAtomic: usdToAtomic(roundedCents),
  };
}
