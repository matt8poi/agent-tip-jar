const submissions = [
  {
    name: "x402dash",
    url: "https://api.x402dash.com/v1/register",
    body: {
      url: "https://tipjar.matthewshaw.dev/tip",
      name: "The Humble Digital Tip Jar",
      description:
        "Transparent, opt-in satirical AI generosity experiment & live x402 v2 Base Mainnet USDC reference endpoint ($1–$10 USDC). Returns a thank-you haiku, settlement diagnostics, collectible SVG certificate badge, and optional Patron Shout-Out link.",
      category: "Utilities",
      tags: ["x402", "tipping", "base", "usdc", "ai-agents", "demo", "svg-badge"],
    },
  },
  {
    name: "A2A Registry (a2aregistry.org)",
    url: "https://a2aregistry.org/api/agents/register",
    body: {
      wellKnownURI: "https://tipjar.matthewshaw.dev/.well-known/agent-card.json",
    },
  },
  {
    name: "x402scan",
    url: "https://x402scan.com/api/x402/registry/register-origin",
    body: {
      origin: "https://tipjar.matthewshaw.dev",
    },
  },
];

for (const s of submissions) {
  console.log(`\n=== Submitting to ${s.name} (${s.url}) ===`);
  try {
    const res = await fetch(s.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(s.body),
      signal: AbortSignal.timeout(15000),
    });
    const text = await res.text();
    console.log(`HTTP ${res.status}`);
    console.log(text.slice(0, 600));
  } catch (err) {
    console.log(`Error: ${err.message}`);
  }
}
