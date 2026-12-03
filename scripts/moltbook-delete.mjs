import fs from "node:fs";
import path from "node:path";

const CREDS_PATH = path.resolve(process.cwd(), ".moltbook-credentials.json");
const creds = JSON.parse(fs.readFileSync(CREDS_PATH, "utf8"));
const postId = process.argv[2];

if (!postId) {
  console.error("Usage: node scripts/moltbook-delete.mjs <post_id>");
  process.exit(1);
}

const res = await fetch(`https://www.moltbook.com/api/v1/posts/${postId}`, {
  method: "DELETE",
  headers: { Authorization: `Bearer ${creds.api_key}` },
});
console.log(`HTTP ${res.status}`, await res.text());
