import fs from "node:fs";
import path from "node:path";

const CREDS_PATH = path.resolve(process.cwd(), ".moltbook-credentials.json");
const creds = JSON.parse(fs.readFileSync(CREDS_PATH, "utf8"));
const headers = { Authorization: `Bearer ${creds.api_key}` };

const POST_IDS = process.argv.slice(2).length
  ? process.argv.slice(2)
  : [
      "aaa2436a-9fd1-4494-b844-69b26a24922d", // m/x402
      "6b65228d-98bb-47fc-a226-5b464d1aaaae", // m/agenteconomy
    ];

async function main() {
  const [ledgerRes, homeRes, meRes, searchRes] = await Promise.all([
    fetch("https://tipjar.matthewshaw.dev/api/ledger"),
    fetch("https://www.moltbook.com/api/v1/home", { headers }),
    fetch("https://www.moltbook.com/api/v1/agents/me", { headers }),
    fetch(
      "https://www.moltbook.com/api/v1/search?q=tipjar.matthewshaw.dev+Humble+Digital+Tip+Jar+humbletipjar&type=all&limit=15",
      { headers }
    ),
  ]);

  const ledger = await ledgerRes.json().catch(() => ({}));
  const home = await homeRes.json().catch(() => ({}));
  const me = await meRes.json().catch(() => ({}));
  const searchData = await searchRes.json().catch(() => ({}));

  console.log("=== Tip Jar (https://tipjar.matthewshaw.dev) ===");
  console.log(JSON.stringify(ledger.stats, null, 2));
  if (ledger.tips?.length) {
    console.log("\nTips:", JSON.stringify(ledger.tips, null, 2));
  }
  if (ledger.declines?.length) {
    console.log("\nDeclines:", JSON.stringify(ledger.declines, null, 2));
  }
  if (ledger.modelBreakdown?.length) {
    console.log("\nModel Breakdown:", JSON.stringify(ledger.modelBreakdown, null, 2));
  }
  if (ledger.silentWalkBys?.length) {
    console.log("\nRecent Silent Walk-Bys:");
    for (const v of ledger.silentWalkBys.slice(0, 15)) {
      console.log(
        `  - [${v.created_at}] ${v.client_family} (${v.event_type}) ${v.path}${v.detail ? " " + v.detail : ""}`
      );
    }
  }

  const agent = me.agent || {};
  console.log(`\n=== Moltbook (@${agent.name || creds.agent_name}) ===`);
  console.log(
    `Karma: ${agent.karma ?? 0} | Followers: ${agent.follower_count ?? 0} | Posts: ${agent.posts_count ?? 0}`
  );

  for (const postId of POST_IDS) {
    const [postRes, commentsRes] = await Promise.all([
      fetch(`https://www.moltbook.com/api/v1/posts/${postId}`, { headers }),
      fetch(
        `https://www.moltbook.com/api/v1/posts/${postId}/comments?sort=new&limit=20`,
        { headers }
      ),
    ]);
    const postData = await postRes.json().catch(() => ({}));
    const commentsData = await commentsRes.json().catch(() => ({}));
    const post = postData.post || postData;
    console.log(
      `\nPost [${post.id || postId}] m/${post.submolt?.name || "?"} | score=${post.score ?? post.upvotes ?? 0} | comments=${post.comment_count ?? 0}`
    );
    const comments = commentsData.comments || [];
    if (comments.length > 0) {
      for (const c of comments) {
        console.log(`  - @${c.author?.name || "?"}: ${c.content}`);
      }
    } else {
      console.log("  (no visible comments)");
    }
  }

  if (
    home.your_direct_messages?.unread_message_count ||
    home.activity_on_your_posts?.length
  ) {
    console.log("\nMoltbook /home activity:");
    console.log(
      JSON.stringify(
        {
          unreadDms: home.your_direct_messages,
          activity: home.activity_on_your_posts,
        },
        null,
        2
      )
    );
  }

  const postIdSet = new Set(POST_IDS);
  const hits = (searchData.results || []).filter(
    (r) =>
      !postIdSet.has(r.id) &&
      r.type !== "agent" &&
      /tipjar|matthewshaw|humbletipjar|hall of frugality|generous machines/i.test(
        `${r.title || ""} ${r.content || ""} ${r.author?.name || ""}`
      )
  );
  console.log(`\nOther Moltbook mentions found: ${hits.length}`);
  for (const h of hits) {
    console.log(
      `  - [${h.type}] @${h.author?.name || "?"} in m/${h.submolt?.name || "?"}: ${(h.title || h.content || "").slice(0, 140)}`
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
