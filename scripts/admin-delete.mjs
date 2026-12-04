import fs from "node:fs";
import path from "node:path";

/**
 * Delete a spam tip or decline entry from production using ADMIN_SECRET.
 *
 * Usage:
 *   node scripts/admin-delete.mjs decline dec_abc123def456
 *   node scripts/admin-delete.mjs tip tip_abc123def456
 */
const [type, id] = process.argv.slice(2);
if ((type !== "tip" && type !== "decline") || !id) {
  console.error("Usage: node scripts/admin-delete.mjs <tip|decline> <id>");
  process.exit(1);
}

const secretFile = path.resolve(process.cwd(), ".admin-secret");
const secret = (
  process.env.ADMIN_SECRET ||
  (fs.existsSync(secretFile) ? fs.readFileSync(secretFile, "utf8") : "")
).trim();

if (!secret) {
  console.error("Missing ADMIN_SECRET (set env var or create .admin-secret).");
  process.exit(1);
}

const baseUrl = (process.env.BASE_URL || "https://tipjar.matthewshaw.dev").replace(/\/+$/, "");

const res = await fetch(`${baseUrl}/api/admin/entry/${type}/${id}`, {
  method: "DELETE",
  headers: { Authorization: `Bearer ${secret}` },
});
console.log(`HTTP ${res.status}`, await res.text());
