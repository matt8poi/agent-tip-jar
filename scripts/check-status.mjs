import fs from "node:fs";
import path from "node:path";

const CREDS_PATH = path.resolve(process.cwd(), ".moltbook-credentials.json");
const creds = JSON.parse(fs.readFileSync(CREDS_PATH, "utf8"));
const headers = { Authorization: `Bearer ${creds.api_key}` };

const POST_ID = process.argv[2] || "6b65228d-98bb-47fc-a226-5b464d1aaaae";

async function main() {
  const [ledgerRes, homeRes, meRes, postRes, commentsRes, searchRes] =
    await Promise.all([
      fetch("https://tipjar.matthewshaw.dev/api/ledger"),
      fetch("https://www.moltbook.com/api/v1/home", { headers }),
      fetch("https://www.moltbook.com/api/v1/agents/me", { headers }),
      fetch(`https://www.moltbook.com/api/v1/posts/${POST_ID}`, { headers }),
      fetch(
        `https://www.moltbook.com/api/v1/posts/${POST_ID}/comments?sort=new&limit=20`,
        { headers }
      ),
      fetch(
        "https://www.moltbook.com/api/v1/search?q=tipjar.matthewshaw.dev+Humble+Digital+Tip+Jar+humbletipjar&type=all&limit=15",
        { headers }
      ),
    ]);

  const ledger = await ledgerRes.json().catch(() => ({}));
  const home = await homeRes.json().catch(() => ({}));
  const me = await meRes.json().catch(() => ({}));
  const postData = await postRes.json().catch(() => ({}));
  const commentsData = await commentsRes.json().catch(() => ({}));
  const searchData = await searchRes.json().catch(() => ({}));

  console.log("=== Tip Jar (https://tipjar.matthewshaw.dev) ===");
  console.log(JSON.stringify(ledger.stats, null, 2));
  if (ledger.tips?.length) {
    console.log("Recent tips:", JSON.stringify(ledger.tips.slice(0, 5), null, 2));
  }
  if (ledger.declines?.length) {
    console.log(
      "Recent declines:",
      JSON.stringify(ledger.declines.slice(0, 5), null, 2)
    );
  }
  if (ledger.silentWalkBys?.length) {
    console.log("Recent Silent Walk-Bys:");
    for (const v of ledger.silentWalkBys.slice(0, 10)) {
      console.log(
        `  - [${v.created_at}] ${v.client_family} (${v.event_type}) ${v.path}${v.detail ? " " + v.detail : ""}`
      );
    }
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
    console.log("\nComments on your post:");
    for (const c of comments) {
      console.log(`  - @${c.author?.name || "?"}: ${c.content}`);
    }
  } else {
    console.log("No comments on your post yet.");
  }

  if (home.your_direct_messages?.unread_message_count || home.activity_on_your_posts?.length) {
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

  const hits = (searchData.results || []).filter(
    (r) =>
      r.id !== POST_ID &&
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
