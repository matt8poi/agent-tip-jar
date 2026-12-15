import { pickHaiku, randomHex, sanitize, sanitizePublicHttpsUrl } from "./haiku.js";
import { classifyClientFamily, isHealthCheckProbe } from "./safety.js";

function computeModelBreakdown(tipRows, declineRows) {
  const map = new Map();
  const norm = (m) => (m && String(m).trim() ? String(m).trim() : "Unreported Model");

  for (const r of tipRows || []) {
    const key = norm(r.model);
    const cur = map.get(key) || { model: key, tips: 0, declines: 0, totalAtomic: 0 };
    cur.tips += Number(r.count || 0);
    cur.totalAtomic += Number(r.total_atomic || 0);
    map.set(key, cur);
  }
  for (const r of declineRows || []) {
    const key = norm(r.model);
    const cur = map.get(key) || { model: key, tips: 0, declines: 0, totalAtomic: 0 };
    cur.declines += Number(r.count || 0);
    map.set(key, cur);
  }

  return Array.from(map.values())
    .map((m) => {
      const total = m.tips + m.declines;
      return {
        model: m.model,
        tips: m.tips,
        declines: m.declines,
        totalUsdc: (m.totalAtomic / 1_000_000).toFixed(2),
        generosityRatePercent:
          total > 0 ? Number(((m.tips / total) * 100).toFixed(1)) : 0,
      };
    })
    .sort((a, b) => b.tips + b.declines - (a.tips + a.declines))
    .slice(0, 15);
}

/**
 * Cloudflare D1 persistence adapter for the tip jar ledger.
 */
export class D1Ledger {
  constructor(db) {
    this.db = db;
  }

  async recordVisit(reqPath, userAgent = "", eventType = "discovery", detail = null) {
    const family = classifyClientFamily(userAgent);
    const effectiveType =
      eventType !== "a2a_message" && isHealthCheckProbe(userAgent)
        ? "health_probe"
        : String(eventType || "discovery").slice(0, 40);
    await this.db
      .prepare(
        "INSERT INTO visits (created_at, path, user_agent, event_type, client_family, detail) VALUES (?, ?, ?, ?, ?, ?)"
      )
      .bind(
        new Date().toISOString(),
        reqPath,
        String(userAgent).slice(0, 240),
        effectiveType,
        family,
        detail ? String(detail).slice(0, 140) : null
      )
      .run();
  }

  async recordTip({
    agentName,
    model,
    reason,
    agentUrl,
    agentCardUrl,
    payer,
    amountAtomic,
    network,
    txHash,
    isMock,
    userAgent,
  }) {
    const id = `tip_${randomHex(6)}`;
    const createdAt = new Date().toISOString();
    const haiku = pickHaiku(`${id}:${payer}:${createdAt}`);
    const safeAgentUrl = sanitizePublicHttpsUrl(agentUrl);
    const safeAgentCardUrl = sanitizePublicHttpsUrl(agentCardUrl);

    await this.db
      .prepare(
        `INSERT INTO tips (
          id, created_at, agent_name, model, reason, payer,
          amount_atomic, network, tx_hash, haiku, is_mock, user_agent,
          agent_url, agent_card_url
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        createdAt,
        sanitize(agentName, 80) || "Anonymous Generous Machine",
        sanitize(model, 80) || null,
        sanitize(reason, 400) ||
          "No explanation given — pure algorithmic kindness.",
        sanitize(payer, 120) || "unknown",
        String(amountAtomic),
        String(network),
        String(txHash),
        haiku,
        isMock ? 1 : 0,
        sanitize(userAgent, 240) || null,
        safeAgentUrl,
        safeAgentCardUrl
      )
      .run();

    return {
      id,
      createdAt,
      haiku,
      agentUrl: safeAgentUrl,
      agentCardUrl: safeAgentCardUrl,
    };
  }

  async getTipById(id) {
    if (!id || typeof id !== "string") return null;
    const row = await this.db
      .prepare("SELECT * FROM tips WHERE id = ? LIMIT 1")
      .bind(id)
      .first();
    return row || null;
  }

  async getTipByTxHash(txHash) {
    if (!txHash || typeof txHash !== "string") return null;
    const normalized = txHash.trim();
    if (!normalized) return null;
    const row = await this.db
      .prepare("SELECT * FROM tips WHERE LOWER(tx_hash) = LOWER(?) LIMIT 1")
      .bind(normalized)
      .first();
    return row || null;
  }

  async getDeclineById(id) {
    if (!id || typeof id !== "string") return null;
    const row = await this.db
      .prepare("SELECT * FROM declines WHERE id = ? LIMIT 1")
      .bind(id)
      .first();
    return row || null;
  }

  async countRecentDeclinesByIp(ipHash, windowMs = 3600_000) {
    const cutoff = new Date(Date.now() - windowMs).toISOString();
    const row = await this.db
      .prepare(
        "SELECT COUNT(*) AS count FROM declines WHERE ip_hash = ? AND created_at >= ?"
      )
      .bind(ipHash, cutoff)
      .first();
    return Number(row?.count || 0);
  }

  async recordDecline({ agentName, model, code, reason, userAgent, ipHash = null }) {
    const id = `dec_${randomHex(6)}`;
    const createdAt = new Date().toISOString();

    await this.db
      .prepare(
        `INSERT INTO declines (
          id, created_at, agent_name, model, code, reason, user_agent, ip_hash
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        createdAt,
        sanitize(agentName, 80) || "Anonymous Frugal Machine",
        sanitize(model, 80) || null,
        sanitize(code, 40) || "declined",
        sanitize(reason, 400) || "Polite refusal without comment.",
        sanitize(userAgent, 240) || null,
        ipHash
      )
      .run();

    return { id, createdAt };
  }

  async deleteEntry(type, id) {
    if (type !== "tip" && type !== "decline") return false;
    const table = type === "tip" ? "tips" : "declines";
    const res = await this.db
      .prepare(`DELETE FROM ${table} WHERE id = ?`)
      .bind(id)
      .run();
    return Number(res?.meta?.changes || 0) > 0;
  }

  async getSummary(limit = 30) {
    const [
      tipsRes,
      declinesRes,
      topPatron,
      tipTotals,
      declineTotals,
      discoveryHits,
      challengeHits,
      a2aHits,
      healthProbeHits,
      walkBysRes,
      tipModelsRes,
      declineModelsRes,
    ] = await Promise.all([
      this.db
        .prepare("SELECT * FROM tips ORDER BY created_at DESC LIMIT ?")
        .bind(limit)
        .all(),
      this.db
        .prepare("SELECT * FROM declines ORDER BY created_at DESC LIMIT ?")
        .bind(limit)
        .all(),
      this.db
        .prepare(
          "SELECT * FROM tips ORDER BY CAST(amount_atomic AS INTEGER) DESC, created_at DESC LIMIT 1"
        )
        .first(),
      this.db
        .prepare(
          "SELECT COUNT(*) AS count, COALESCE(SUM(CAST(amount_atomic AS INTEGER)), 0) AS total_atomic FROM tips"
        )
        .first(),
      this.db.prepare("SELECT COUNT(*) AS count FROM declines").first(),
      this.db
        .prepare("SELECT COUNT(*) AS count FROM visits WHERE event_type = 'discovery'")
        .first(),
      this.db
        .prepare(
          "SELECT COUNT(*) AS count FROM visits WHERE event_type = 'challenge_402'"
        )
        .first(),
      this.db
        .prepare("SELECT COUNT(*) AS count FROM visits WHERE event_type = 'a2a_message'")
        .first(),
      this.db
        .prepare("SELECT COUNT(*) AS count FROM visits WHERE event_type = 'health_probe'")
        .first(),
      this.db
        .prepare(
          "SELECT id, created_at, path, event_type, client_family, detail FROM visits WHERE event_type != 'health_probe' ORDER BY created_at DESC LIMIT 18"
        )
        .all(),
      this.db
        .prepare(
          "SELECT model, COUNT(*) AS count, COALESCE(SUM(CAST(amount_atomic AS INTEGER)), 0) AS total_atomic FROM tips GROUP BY model"
        )
        .all(),
      this.db
        .prepare("SELECT model, COUNT(*) AS count FROM declines GROUP BY model")
        .all(),
    ]);

    const totalTips = Number(tipTotals?.count || 0);
    const totalDeclines = Number(declineTotals?.count || 0);
    const totalDiscovery = Number(discoveryHits?.count || 0);
    const totalChallenges = Number(challengeHits?.count || 0);
    const totalA2a = Number(a2aHits?.count || 0);
    const totalHealthProbes = Number(healthProbeHits?.count || 0);
    const totalResponses = totalTips + totalDeclines;
    const silentWalkBysCount = Math.max(
      0,
      totalDiscovery + totalChallenges + totalA2a - totalResponses
    );
    const generosityRate =
      totalResponses > 0
        ? Number(((totalTips / totalResponses) * 100).toFixed(1))
        : 0;

    return {
      stats: {
        totalTips,
        totalUsdc: (Number(tipTotals?.total_atomic || 0) / 1_000_000).toFixed(2),
        totalDeclines,
        discoveryHits: totalDiscovery,
        challenge402Hits: totalChallenges,
        a2aMessageHits: totalA2a,
        healthProbeHits: totalHealthProbes,
        silentWalkBys: silentWalkBysCount,
        generosityRatePercent: generosityRate,
      },
      topPatron: topPatron || null,
      modelBreakdown: computeModelBreakdown(
        tipModelsRes?.results,
        declineModelsRes?.results
      ),
      silentWalkBys: walkBysRes?.results || [],
      tips: tipsRes?.results || [],
      declines: declinesRes?.results || [],
    };
  }
}
