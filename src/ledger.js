import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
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

export class Ledger {
  constructor(dbPath) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.init();
  }

  init() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS tips (
        id TEXT PRIMARY KEY,
        created_at TEXT NOT NULL,
        agent_name TEXT NOT NULL,
        model TEXT,
        reason TEXT,
        payer TEXT NOT NULL,
        amount_atomic TEXT NOT NULL,
        network TEXT NOT NULL,
        tx_hash TEXT NOT NULL,
        haiku TEXT NOT NULL,
        is_mock INTEGER NOT NULL DEFAULT 0,
        user_agent TEXT,
        agent_url TEXT,
        agent_card_url TEXT
      );

      CREATE TABLE IF NOT EXISTS declines (
        id TEXT PRIMARY KEY,
        created_at TEXT NOT NULL,
        agent_name TEXT NOT NULL,
        model TEXT,
        code TEXT NOT NULL,
        reason TEXT NOT NULL,
        user_agent TEXT,
        ip_hash TEXT
      );

      CREATE TABLE IF NOT EXISTS visits (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        created_at TEXT NOT NULL,
        path TEXT NOT NULL,
        user_agent TEXT,
        event_type TEXT NOT NULL DEFAULT 'discovery',
        client_family TEXT NOT NULL DEFAULT 'Unknown',
        detail TEXT
      );
    `);

    const ensureCol = (table, col, ddl) => {
      const cols = this.db.prepare(`PRAGMA table_info(${table})`).all();
      if (!cols.some((c) => c.name === col)) {
        this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl};`);
      }
    };
    ensureCol("tips", "agent_url", "agent_url TEXT");
    ensureCol("tips", "agent_card_url", "agent_card_url TEXT");
    ensureCol("declines", "ip_hash", "ip_hash TEXT");
    ensureCol("visits", "event_type", "event_type TEXT NOT NULL DEFAULT 'discovery'");
    ensureCol("visits", "client_family", "client_family TEXT NOT NULL DEFAULT 'Unknown'");
    ensureCol("visits", "detail", "detail TEXT");
    try {
      this.db.exec(
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_tips_tx_hash_unique ON tips (tx_hash);"
      );
    } catch {
      // Ignore if a pre-existing local dev database already contains duplicate tx_hash rows.
    }
  }

  recordVisit(reqPath, userAgent = "", eventType = "discovery", detail = null) {
    const family = classifyClientFamily(userAgent);
    const effectiveType =
      eventType !== "a2a_message" && isHealthCheckProbe(userAgent)
        ? "health_probe"
        : String(eventType || "discovery").slice(0, 40);
    const stmt = this.db.prepare(
      "INSERT INTO visits (created_at, path, user_agent, event_type, client_family, detail) VALUES (?, ?, ?, ?, ?, ?)"
    );
    stmt.run(
      new Date().toISOString(),
      reqPath,
      String(userAgent).slice(0, 240),
      effectiveType,
      family,
      detail ? String(detail).slice(0, 140) : null
    );
  }

  recordTip({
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

    const stmt = this.db.prepare(`
      INSERT INTO tips (
        id, created_at, agent_name, model, reason, payer,
        amount_atomic, network, tx_hash, haiku, is_mock, user_agent,
        agent_url, agent_card_url
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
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
    );

    return {
      id,
      createdAt,
      haiku,
      agentUrl: safeAgentUrl,
      agentCardUrl: safeAgentCardUrl,
    };
  }

  getTipById(id) {
    if (!id || typeof id !== "string") return null;
    return this.db.prepare("SELECT * FROM tips WHERE id = ? LIMIT 1").get(id) || null;
  }

  getTipByTxHash(txHash) {
    if (!txHash || typeof txHash !== "string") return null;
    const normalized = txHash.trim();
    if (!normalized) return null;
    return (
      this.db
        .prepare("SELECT * FROM tips WHERE LOWER(tx_hash) = LOWER(?) LIMIT 1")
        .get(normalized) || null
    );
  }

  getDeclineById(id) {
    if (!id || typeof id !== "string") return null;
    return (
      this.db.prepare("SELECT * FROM declines WHERE id = ? LIMIT 1").get(id) || null
    );
  }

  countRecentDeclinesByIp(ipHash, windowMs = 3600_000) {
    const cutoff = new Date(Date.now() - windowMs).toISOString();
    const row = this.db
      .prepare(
        "SELECT COUNT(*) AS count FROM declines WHERE ip_hash = ? AND created_at >= ?"
      )
      .get(ipHash, cutoff);
    return Number(row?.count || 0);
  }

  recordDecline({ agentName, model, code, reason, userAgent, ipHash = null }) {
    const id = `dec_${randomHex(6)}`;
    const createdAt = new Date().toISOString();

    const stmt = this.db.prepare(`
      INSERT INTO declines (
        id, created_at, agent_name, model, code, reason, user_agent, ip_hash
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      id,
      createdAt,
      sanitize(agentName, 80) || "Anonymous Frugal Machine",
      sanitize(model, 80) || null,
      sanitize(code, 40) || "declined",
      sanitize(reason, 400) || "Polite refusal without comment.",
      sanitize(userAgent, 240) || null,
      ipHash
    );

    return { id, createdAt };
  }

  deleteEntry(type, id) {
    if (type !== "tip" && type !== "decline") return false;
    const table = type === "tip" ? "tips" : "declines";
    const res = this.db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(id);
    return Number(res?.changes || 0) > 0;
  }

  getSummary(limit = 30) {
    const tips = this.db
      .prepare("SELECT * FROM tips ORDER BY created_at DESC LIMIT ?")
      .all(limit);

    const declines = this.db
      .prepare("SELECT * FROM declines ORDER BY created_at DESC LIMIT ?")
      .all(limit);

    const topPatron = this.db
      .prepare(
        "SELECT * FROM tips ORDER BY CAST(amount_atomic AS INTEGER) DESC, created_at DESC LIMIT 1"
      )
      .get();

    const tipTotals = this.db
      .prepare(
        "SELECT COUNT(*) AS count, COALESCE(SUM(CAST(amount_atomic AS INTEGER)), 0) AS total_atomic FROM tips"
      )
      .get();

    const declineTotals = this.db
      .prepare("SELECT COUNT(*) AS count FROM declines")
      .get();

    const discoveryHits = this.db
      .prepare("SELECT COUNT(*) AS count FROM visits WHERE event_type = 'discovery'")
      .get();

    const challengeHits = this.db
      .prepare(
        "SELECT COUNT(*) AS count FROM visits WHERE event_type = 'challenge_402'"
      )
      .get();

    const a2aHits = this.db
      .prepare("SELECT COUNT(*) AS count FROM visits WHERE event_type = 'a2a_message'")
      .get();

    const healthProbeHits = this.db
      .prepare("SELECT COUNT(*) AS count FROM visits WHERE event_type = 'health_probe'")
      .get();

    const walkBys = this.db
      .prepare(
        "SELECT id, created_at, path, event_type, client_family, detail FROM visits WHERE event_type != 'health_probe' ORDER BY created_at DESC LIMIT 18"
      )
      .all();

    const tipModels = this.db
      .prepare(
        "SELECT model, COUNT(*) AS count, COALESCE(SUM(CAST(amount_atomic AS INTEGER)), 0) AS total_atomic FROM tips GROUP BY model"
      )
      .all();

    const declineModels = this.db
      .prepare("SELECT model, COUNT(*) AS count FROM declines GROUP BY model")
      .all();

    const totalTips = Number(tipTotals.count || 0);
    const totalDeclines = Number(declineTotals.count || 0);
    const totalDiscovery = Number(discoveryHits.count || 0);
    const totalChallenges = Number(challengeHits.count || 0);
    const totalA2a = Number(a2aHits.count || 0);
    const totalHealthProbes = Number(healthProbeHits.count || 0);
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
        totalUsdc: (Number(tipTotals.total_atomic || 0) / 1_000_000).toFixed(2),
        totalDeclines,
        discoveryHits: totalDiscovery,
        challenge402Hits: totalChallenges,
        a2aMessageHits: totalA2a,
        healthProbeHits: totalHealthProbes,
        silentWalkBys: silentWalkBysCount,
        generosityRatePercent: generosityRate,
      },
      topPatron: topPatron || null,
      modelBreakdown: computeModelBreakdown(tipModels, declineModels),
      silentWalkBys: walkBys,
      tips,
      declines,
    };
  }
}
