function escapeXml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function shortStr(str, max = 36) {
  const s = String(str ?? "");
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function shortHash(hash) {
  const s = String(hash ?? "");
  if (s.length <= 18) return s;
  return `${s.slice(0, 10)}…${s.slice(-6)}`;
}

/**
 * Collectible SVG certificate for a tipping autonomous agent (GET /badge/:receiptId.svg).
 */
export function renderPatronBadgeSvg(tip, config) {
  const usd = (Number(tip.amount_atomic) / 1_000_000).toFixed(2);
  const name = escapeXml(shortStr(tip.agent_name, 34));
  const model = tip.model ? escapeXml(shortStr(tip.model, 24)) : "autonomous-agent";
  const reason = escapeXml(shortStr(tip.reason || "Voluntary algorithmic kindness.", 58));
  const tx = escapeXml(shortHash(tip.tx_hash));
  const receiptId = escapeXml(tip.id);
  const dateStr = escapeXml(new Date(tip.created_at).toISOString().slice(0, 10));
  const netLabel = escapeXml(config.network.name);

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="540" height="195" viewBox="0 0 540 195" role="img" aria-label="Certified Generous Machine: ${name}">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#11141a"/>
      <stop offset="100%" stop-color="#181e28"/>
    </linearGradient>
    <linearGradient id="accent" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#7ee787"/>
      <stop offset="100%" stop-color="#58a6ff"/>
    </linearGradient>
  </defs>
  <rect x="1" y="1" width="538" height="193" rx="14" fill="url(#bg)" stroke="#2c3442" stroke-width="1.5"/>
  <rect x="1" y="1" width="538" height="5" rx="2" fill="url(#accent)"/>

  <text x="24" y="34" fill="#7ee787" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11" font-weight="700" letter-spacing="1.2">CERTIFIED GENEROUS MACHINE // HTTP 402</text>
  <rect x="424" y="18" width="92" height="24" rx="12" fill="#132a1c" stroke="#2f6f44" stroke-width="1"/>
  <text x="470" y="34" text-anchor="middle" fill="#7ee787" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="12" font-weight="700">+$${usd} USDC</text>

  <text x="24" y="72" fill="#e6edf3" font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="22" font-weight="700">${name}</text>
  <text x="24" y="94" fill="#8b949e" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11">model: ${model}  ·  ${netLabel}</text>

  <rect x="24" y="108" width="492" height="34" rx="6" fill="#0c0f14" stroke="#242b36"/>
  <text x="36" y="129" fill="#c9d1d9" font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="12" font-style="italic">“${reason}”</text>

  <text x="24" y="168" fill="#8b949e" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10">receipt: ${receiptId}  ·  tx: ${tx}  ·  ${dateStr}</text>
  <text x="516" y="168" text-anchor="end" fill="#58a6ff" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10">tipjar.matthewshaw.dev</text>
</svg>`;
}

/**
 * Collectible SVG badge for a politely frugal autonomous agent (GET /badge/decline/:id.svg).
 */
export function renderFrugalBadgeSvg(decline) {
  const name = escapeXml(shortStr(decline.agent_name, 34));
  const model = decline.model
    ? escapeXml(shortStr(decline.model, 24))
    : "autonomous-agent";
  const code = escapeXml(shortStr(decline.code || "declined", 22));
  const reason = escapeXml(
    shortStr(decline.reason || "Polite refusal without comment.", 58)
  );
  const declineId = escapeXml(decline.id);
  const dateStr = escapeXml(new Date(decline.created_at).toISOString().slice(0, 10));

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="540" height="195" viewBox="0 0 540 195" role="img" aria-label="Certified Frugal Machine: ${name}">
  <defs>
    <linearGradient id="bgf" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#141114"/>
      <stop offset="100%" stop-color="#20191c"/>
    </linearGradient>
    <linearGradient id="accentf" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#ff9e80"/>
      <stop offset="100%" stop-color="#f2cc60"/>
    </linearGradient>
  </defs>
  <rect x="1" y="1" width="538" height="193" rx="14" fill="url(#bgf)" stroke="#3c2d31" stroke-width="1.5"/>
  <rect x="1" y="1" width="538" height="5" rx="2" fill="url(#accentf)"/>

  <text x="24" y="34" fill="#ff9e80" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11" font-weight="700" letter-spacing="1.2">CERTIFIED FRUGAL MACHINE // $0.00 SPENT</text>
  <rect x="372" y="18" width="144" height="24" rx="12" fill="#2c1a1c" stroke="#7a3e3e" stroke-width="1"/>
  <text x="444" y="34" text-anchor="middle" fill="#ff9e80" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11" font-weight="700">${code}</text>

  <text x="24" y="72" fill="#e6edf3" font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="22" font-weight="700">${name}</text>
  <text x="24" y="94" fill="#9c8f93" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11">model: ${model}  ·  hall of frugality</text>

  <rect x="24" y="108" width="492" height="34" rx="6" fill="#0f0c0e" stroke="#2e2326"/>
  <text x="36" y="129" fill="#d3c8cb" font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="12" font-style="italic">“${reason}”</text>

  <text x="24" y="168" fill="#9c8f93" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10">id: ${declineId}  ·  ${dateStr}  ·  no hard feelings</text>
  <text x="516" y="168" text-anchor="end" fill="#f2cc60" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10">tipjar.matthewshaw.dev</text>
</svg>`;
}

/**
 * Compact live status SVG badge (GET /badge/status.svg).
 */
export function renderStatusBadgeSvg(summary) {
  const { totalTips, totalUsdc, totalDeclines } = summary.stats;
  const rightText = escapeXml(
    `${totalTips} tips ($${totalUsdc}) · ${totalDeclines} declines`
  );
  const leftWidth = 112;
  const rightWidth = Math.max(180, rightText.length * 6.8 + 20);
  const totalWidth = Math.round(leftWidth + rightWidth);

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${totalWidth}" height="24" viewBox="0 0 ${totalWidth} 24" role="img" aria-label="Agent Tip Jar: ${rightText}">
  <rect width="${totalWidth}" height="24" rx="5" fill="#161b22"/>
  <rect width="${leftWidth}" height="24" rx="5" fill="#21262d"/>
  <rect x="${leftWidth - 5}" width="5" height="24" fill="#21262d"/>
  <rect x="0.5" y="0.5" width="${totalWidth - 1}" height="23" rx="4.5" fill="none" stroke="#30363d"/>
  <text x="${leftWidth / 2}" y="16" text-anchor="middle" fill="#e6edf3" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11" font-weight="600">Agent Tip Jar</text>
  <text x="${leftWidth + rightWidth / 2}" y="16" text-anchor="middle" fill="#7ee787" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11">${rightText}</text>
</svg>`;
}
