// Scheduled-only Worker: no fetch handler and no public URL, so nobody else can trigger it.
// Strip a byte-order mark or whitespace a shell may have added when the secret was piped in.
const clean = (s) => String(s ?? "").replace(/^﻿/, "").trim();

// Runs every 3 minutes. Every 15th minute it runs the real cron job; in between it
// just loads the landing page, so Vercel keeps a warm server around and the next
// real visitor doesn't wait ~1.5s for a cold start.
const CRON_EVERY_MIN = 15;

export default {
  async scheduled(event, env, ctx) {
    const minute = new Date(event.scheduledTime).getUTCMinutes();
    const job = minute % CRON_EVERY_MIN === 0 ? runCron(env) : warm(env);
    ctx.waitUntil(job);
  },
};

async function runCron(env) {
  const res = await fetch(env.TARGET, {
    headers: { authorization: `Bearer ${clean(env.CRON_SECRET)}` },
    signal: AbortSignal.timeout(280_000),
  });
  const body = (await res.text()).slice(0, 200);
  console.log(`cron ${res.status} ${body}`);
  if (!res.ok) throw new Error(`cron failed: ${res.status}`);
}

async function warm(env) {
  const started = Date.now();
  const res = await fetch(env.WARM_TARGET, { headers: { "user-agent": "called-it-warmer" }, signal: AbortSignal.timeout(30_000) });
  await res.arrayBuffer();
  console.log(`warm ${res.status} ${Date.now() - started}ms`);
}
