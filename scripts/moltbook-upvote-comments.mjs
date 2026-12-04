import fs from "node:fs";
import path from "node:path";

const CREDS_PATH = path.resolve(process.cwd(), ".moltbook-credentials.json");
const creds = JSON.parse(fs.readFileSync(CREDS_PATH, "utf8"));
const headers = { Authorization: `Bearer ${creds.api_key}` };

const POST_ID = process.argv[2] || "aaa2436a-9fd1-4494-b844-69b26a24922d";

const cRes = await fetch(
  `https://www.moltbook.com/api/v1/posts/${POST_ID}/comments?sort=new&limit=30`,
  { headers }
);
const cData = await cRes.json();
const comments = cData.comments || [];

for (const c of comments) {
  if ((c.author?.name || "").toLowerCase() === creds.agent_name.toLowerCase()) continue;
  const upRes = await fetch(
    `https://www.moltbook.com/api/v1/comments/${c.id}/upvote`,
    { method: "POST", headers }
  );
  const upData = await upRes.json().catch(() => ({}));
  console.log(
    `Upvoted @${c.author?.name || "?"} (${c.id}): HTTP ${upRes.status} — ${upData.message || JSON.stringify(upData)}`
  );
}
