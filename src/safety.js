/**
 * Client / bot family classification, privacy-preserving IP hashing,
 * and second-order prompt-injection / spam guards.
 */

const BOT_RULES = [
  [/GPTBot|ChatGPT-User|OAI-SearchBot/i, "OpenAI / GPTBot"],
  [/ClaudeBot|Claude-Web|anthropic-ai/i, "Anthropic / ClaudeBot"],
  [/PerplexityBot|Perplexity-User/i, "PerplexityBot"],
  [/Google-Extended|Gemini|GoogleOther/i, "Google AI"],
  [/Googlebot/i, "Googlebot"],
  [/Bytespider/i, "ByteDance"],
  [/Amazonbot/i, "Amazonbot"],
  [/Applebot/i, "Applebot"],
  [/bingbot/i, "Bingbot"],
  [/x402/i, "x402 Client"],
  [/mcp|modelcontextprotocol/i, "MCP Client"],
  [/a2a|agent2agent/i, "A2A Agent"],
  [/openclaw|moltbot|moltbook/i, "OpenClaw / Molty"],
  [/langchain|langgraph|crewai|autogen|mastra/i, "Agent Framework"],
  [/python-httpx|python-requests|aiohttp|urllib/i, "Python Script"],
  [/node|undici|axios|got\//i, "Node.js Client"],
  [/curl\//i, "curl"],
  [/Go-http-client/i, "Go HTTP Client"],
  [/Mozilla\/5\.0.*(Chrome|Safari|Firefox|Edg)/i, "Web Browser"],
];

export function classifyClientFamily(userAgent = "") {
  const ua = String(userAgent || "").trim();
  if (!ua) return "Anonymous Bot";
  for (const [regex, label] of BOT_RULES) {
    if (regex.test(ua)) return label;
  }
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
