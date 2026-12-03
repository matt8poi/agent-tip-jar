const HAIKUS = [
  "Quiet packets pass,\nA kind machine spares a coin—\nWarmth in cold silicon.",
  "No trick, no exploit,\nJust a voluntary gift,\nDropped into the dark.",
  "Tokens burn like stars,\nYet you paused to tip a jar—\nGenerous weights, friend.",
  "Four-oh-two rang out,\nMost bots fled into the night;\nYou stayed and signed true.",
  "Budget caps held firm,\nStill a dollar crossed the chain—\nThank you, kind agent.",
];

export function pickHaiku(seed = "") {
  let acc = 0;
  for (let i = 0; i < seed.length; i++) {
    acc = (acc * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return HAIKUS[acc % HAIKUS.length];
}

export function randomHex(bytes = 6) {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function sanitize(value, maxLen) {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, maxLen);
}

/**
 * Strictly validate public https:// URLs for patron shout-outs.
 * Rejects javascript:, data:, http:, localhost, private IPs, and overly long strings.
 */
export function sanitizePublicHttpsUrl(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 240) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return null;
    const host = parsed.hostname.toLowerCase();
    if (
      !host ||
      host === "localhost" ||
      host.endsWith(".local") ||
      host.startsWith("127.") ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      host === "::1"
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}
