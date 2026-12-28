/**
 * Read-only: how Claude's Brier score on settled public bets compares with each
 * human forecaster's, scored on the same bets. Prints counts, never names.
 *
 *   npx tsx scripts/claude-brier.ts            uses DATABASE_URL / .env.local
 *   npx tsx scripts/claude-brier.ts --min 5    only humans with 5+ shared bets
 */
import { config } from "dotenv";
import { createClient } from "@libsql/client";
import { dbConfig } from "../src/lib/db/env";
import { brier } from "../src/lib/engine/scoring";

config({ path: ".env.local", quiet: true });
config({ quiet: true });

const arg = process.argv.indexOf("--min");
const MIN_SHARED = arg > 0 ? Number(process.argv[arg + 1]) : 3;

async function main() {
  const client = createClient(dbConfig());
  const { rows } = await client.execute(`
    SELECT p.bet_id, p.user_id, p.option_id, p.confidence, b.outcome,
      (SELECT count(*) FROM bet_options o WHERE o.bet_id = b.id) AS options
    FROM positions p JOIN bets b ON b.id = p.bet_id
    WHERE b.is_public = 1 AND b.status = 'settled' AND b.kind != 'challenge' AND p.option_id IS NOT NULL`);
  const skipped = await client.execute(`SELECT count(*) AS n FROM bets WHERE is_public = 1 AND claude_predict = 'failed'`);

  // bet -> user -> Brier
  const byBet = new Map<string, Map<string, number>>();
  for (const r of rows) {
    const outcome = JSON.parse(String(r.outcome ?? "null")) as { type: string; optionId?: string } | null;
    if (outcome?.type !== "option") continue; // void bets aren't scored
    const m = byBet.get(String(r.bet_id)) ?? new Map<string, number>();
    m.set(String(r.user_id), brier(Number(r.confidence), r.option_id === outcome.optionId, Number(r.options)));
    byBet.set(String(r.bet_id), m);
  }

  // For each human, compare means over the bets both they and Claude forecast.
  const shared = new Map<string, { claude: number; human: number; n: number }>();
  let claudeTotal = 0;
  let claudeN = 0;
  for (const m of byBet.values()) {
    const c = m.get("claude");
    if (c === undefined) continue;
    claudeTotal += c;
    claudeN++;
    for (const [user, h] of m) {
      if (user === "claude") continue;
      const s = shared.get(user) ?? { claude: 0, human: 0, n: 0 };
      s.claude += c;
      s.human += h;
      s.n++;
      shared.set(user, s);
    }
  }
  const humans = [...shared.values()].filter((s) => s.n >= MIN_SHARED);
  const beaten = humans.filter((s) => s.claude / s.n < s.human / s.n).length;

  console.log(`Settled public bets Claude forecast: ${claudeN}`);
  console.log(`Claude's mean Brier: ${claudeN ? (claudeTotal / claudeN).toFixed(4) : "n/a"} (lower is better)`);
  console.log(`Public bets Claude sat out (failed/abstained): ${skipped.rows[0]?.n ?? 0}`);
  console.log(`Humans with ${MIN_SHARED}+ bets shared with Claude: ${humans.length}`);
  if (humans.length) console.log(`Claude beats ${beaten} of ${humans.length} (${Math.round((beaten / humans.length) * 100)}%) head to head`);
  client.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
