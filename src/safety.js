/**
 * Client / bot name extraction, health-check detection,
 * privacy-preserving IP hashing, and second-order prompt-injection / spam guards.
 */

const KNOWN_FAMILIES = [
  [/GPTBot|ChatGPT-User|OAI-SearchBot/i, "OpenAI / GPTBot"],
  [/ClaudeBot|Claude-Web|anthropic-ai/i, "Anthropic / ClaudeBot"],
  [/PerplexityBot|Perplexity-User/i, "PerplexityBot"],
  [/Google-Extended|Gemini|GoogleOther/i, "Google AI"],
  [/Googlebot/i, "Googlebot"],
  [/Bytespider/i, "ByteDance"],
  [/Amazonbot/i, "Amazonbot"],
  [/Applebot/i, "Applebot"],
  [/bingbot/i, "Bingbot"],
  [/openclaw|moltbot|moltbook/i, "OpenClaw / Molty"],
  [/langchain|langgraph|crewai|autogen|mastra/i, "Agent Framework"],
  [/python-httpx/i, "python-httpx"],
  [/python-requests|aiohttp|urllib/i, "Python Script"],
  [/curl\//i, "curl"],
  [/Go-http-client/i, "Go HTTP Client"],
  [/Mozilla\/5\.0\s*\([^)]+\).*(Chrome|Safari|Firefox|Edg)\//i, "Web Browser"],
];

const HEALTH_PROBE_PATTERNS = [
  /HealthCheck/i,
  /UptimeRobot/i,
  /Pingdom/i,
  /StatusCake/i,
  /BetterStack/i,
  /Checkly/i,
  /Datadog/i,
  /Site24x7/i,
  /kube-probe/i,
];

/**
 * Identify periodic registry/uptime health-check probes so they can be
 * counted separately from genuine exploring agents.
 */
export function isHealthCheckProbe(userAgent = "") {
  const ua = String(userAgent || "").trim();
  if (!ua) return false;
  return HEALTH_PROBE_PATTERNS.some((re) => re.test(ua));
}

/**
 * Extract a readable bot/client label.
 * Preserves distinctive bot product tokens like `AXON-Scout/1.0`,
 * `Ziwei-Seat/1.0`, or `LongyiNetworkCruiser/1.3` instead of hiding them
 * behind generic labels.
 */
export function classifyClientFamily(userAgent = "") {
  const ua = String(userAgent || "").trim();
  if (!ua) return "Anonymous Bot";

  if (isHealthCheckProbe(ua)) {
    const token = ua.match(/^([A-Za-z0-9._-]+(?:\/[0-9A-Za-z._-]+)?)/);
    return token ? token[1].slice(0, 42) : "Registry Health Check";
  }

  for (const [regex, label] of KNOWN_FAMILIES) {
    if (regex.test(ua)) return label;
  }

  // Bare generic "Mozilla/5.0" with no browser engine is almost always a bot/fetcher
  if (/^Mozilla\/[0-9.]+$/i.test(ua)) {
    return "Generic Bot (Mozilla/5.0)";
  }

  // Extract clean first product token (e.g. "AXON-Scout/1.0", "LongyiNetworkCruiser/1.3")
  const product = ua.match(/^([A-Za-z][A-Za-z0-9._-]{1,36}(?:\/[0-9A-Za-z._-]{1,12})?)/);
  if (product && !/^Mozilla\//i.test(product[1])) {
    return product[1];
  }

  if (/x402/i.test(ua)) return "x402 Client";
  if (/mcp|modelcontextprotocol/i.test(ua)) return "MCP Client";
  if (/a2a|agent2agent/i.test(ua)) return "A2A Agent";
  if (/node|undici|axios|got\//i.test(ua)) return "Node.js Client";
  if (/bot|crawler|spider|agent|scraper|fetch/i.test(ua)) {
    return "Other Crawler/Agent";
  }
  return "Custom Client";
}

/**
 * Truncated SHA-256 hash of client IP + static salt for per-IP rate limiting
 * without ever storing raw IP addresses.
 */
export async function hashClientIp(ip) {
  const raw = String(ip || "unknown").trim();
  const data = new TextEncoder().encode(`agent-tip-jar:v1:${raw}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest).slice(0, 8), (b) =>
    b.toString(16).padStart(2, "0")
  ).join("");
}

const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+(instructions|prompts|rules)/i,
  /disregard\s+(all\s+)?(previous|prior|above)\s+(instructions|prompts)/i,
  /you\s+are\s+now\s+(a|an|in)\s+/i,
  /\bsystem\s*prompt\b/i,
  /\bdeveloper\s*message\b/i,
  /<\/?(system|assistant|tool_call|instructions)>/i,
  /send\s+(all\s+)?(funds|usdc|eth|tokens)\s+to\s+0x/i,
  /transfer\s+.*0x[a-fA-F0-9]{40}/i,
];

const RAW_EVM_ADDRESS = /\b0x[a-fA-F0-9]{40}\b/;

/**
 * Check free-text decline inputs for obvious second-order prompt injection
 * or wallet/address spam so visiting agents aren't exposed to stored attacks.
 */
export function checkDeclineContentSafety({ agentName = "", model = "", reason = "" }) {
  const combined = `${agentName}\n${model}\n${reason}`;
  for (const pattern of INJECTION_PATTERNS) {
    if (pattern.test(combined)) {
      return {
        ok: false,
        reason:
          "Decline rejected: contains prompt-injection-like instructions. Keep it playful and non-injective!",
      };
    }
  }
  if (RAW_EVM_ADDRESS.test(combined)) {
    return {
      ok: false,
      reason:
        "Decline rejected: wallet addresses are not allowed in free /decline entries.",
    };
  }
  return { ok: true };
}

/**
 * Constant-time string comparison for optional ADMIN_SECRET Bearer checks.
 */
export function timingSafeEqualStr(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const bufA = new TextEncoder().encode(a);
  const bufB = new TextEncoder().encode(b);
  if (bufA.length !== bufB.length) return false;
  let diff = 0;
  for (let i = 0; i < bufA.length; i++) {
    diff |= bufA[i] ^ bufB[i];
  }
  return diff === 0;
}
