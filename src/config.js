import fs from "node:fs";
import path from "node:path";
import { resolveRuntimeConfig } from "./networks.js";

/**
 * Minimal zero-dependency .env loader (does not overwrite existing env vars).
 */
export function loadDotEnv(filePath = path.resolve(process.cwd(), ".env")) {
  if (!fs.existsSync(filePath)) return;
  const raw = fs.readFileSync(filePath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

export function getConfig() {
  loadDotEnv();
  const port = Number(process.env.PORT || 3402);
  const host = process.env.HOST || "127.0.0.1";
  const runtime = resolveRuntimeConfig(
    {
      ...process.env,
      MOCK_SETTLEMENT: process.env.MOCK_SETTLEMENT ?? "true",
    },
    `http://localhost:${port}`
  );

  return {
    port,
    host,
    dbPath: path.resolve(
      process.cwd(),
      process.env.DB_PATH || "./data/tipjar.sqlite"
    ),
    ...runtime,
  };
}
