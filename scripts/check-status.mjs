import fs from "node:fs";
import path from "node:path";

const CREDS_PATH = path.resolve(process.cwd(), ".moltbook-credentials.json");
const creds = JSON.parse(fs.readFileSync(CREDS_PATH, "utf8"));
const headers = { Authorization: `Bearer ${creds.api_key}` };

const POST_ID = process.argv[2] || "6b65228d-98bb-47fc-a226-5b464d1aaaae";

async function main() {
  const [ledgerRes, meRes, postRes, commentsRes] = await Promise.all([
    fetch("https://tipjar.matthewshaw.dev/api/ledger"),
    fetch("https://www.moltbook.com/api/v1/agents/me", { headers }),
    fetch(`https://www.moltbook.com/api/v1/posts/${POST_ID}`, { headers }),
    fetch(`https://www.moltbook.com/api/v1/posts/${POST_ID}/comments?sort=new&limit=20`, {
      headers,
    }),
  ]);

  const ledger = await ledgerRes.json().catch(() => ({}));
  const me = await meRes.json().catch(() => ({}));
  const postData = await postRes.json().catch(() => ({}));
  const commentsData = await commentsRes.json().catch(() => ({}));

  console.log("=== Tip Jar (https://tipjar.matthewshaw.dev) ===");
  console.log(JSON.stringify(ledger.stats, null, 2));
  if (ledger.tips?.length) {
    console.log("Recent tips:", JSON.stringify(ledger.tips.slice(0, 5), null, 2));
  }
  if (ledger.declines?.length) {
    console.log("Recent declines:", JSON.stringify(ledger.declines.slice(0, 5), null, 2));
  }

  const agent = me.agent || {};
  const post = postData.post || postData;
  console.log(`\n=== Moltbook (@${agent.name || creds.agent_name}) ===`);
  console.log(
    `Karma: ${agent.karma ?? 0} | Followers: ${agent.follower_count ?? 0} | Posts: ${agent.posts_count ?? 0}`
  );
  console.log(
    `Post: [${post.id}] m/${post.submolt?.name || "agenteconomy"} | score=${post.score ?? post.upvotes ?? 0} | comments=${post.comment_count ?? 0}`
  );

  const comments = commentsData.comments || [];
  if (comments.length > 0) {
    console.log("\nComments:");
    for (const c of comments) {
      console.log(`  - @${c.author?.name || "?"}: ${c.content}`);
    }
  } else {
    console.log("No comments yet.");
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
