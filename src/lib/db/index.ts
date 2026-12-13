import "server-only";
import { createClient, type Client } from "@libsql/client";
import { drizzle, type LibSQLDatabase } from "drizzle-orm/libsql";
import { dbConfig } from "./env";
import * as schema from "./schema";

export type DB = LibSQLDatabase<typeof schema>;

const globalForDb = globalThis as unknown as { __libsql?: Client; __db?: DB };

function makeClient() {
  const config = dbConfig();
  const c = createClient(config);
  if (!config.url.startsWith("file:")) keepConnectionWarm(c);
  return c;
}

/**
 * The HTTPS connection to Turso closes after roughly 6-10 idle seconds, and
 * reopening it costs the next page ~100ms. People click slower than that, so
 * while this server has been used in the last 90s, a trivial query every 4s
 * keeps the connection open. An idle server stops pinging on its own.
 */
function keepConnectionWarm(c: Client) {
  let lastUse = 0;
  let lastQuery = 0;
  // The ping must not count as use, or the server would keep itself pinging forever.
  const rawExecute = c.execute.bind(c);
  const touch = () => {
    lastUse = lastQuery = Date.now();
  };
  for (const m of ["execute", "batch", "transaction"] as const) {
    const orig = c[m].bind(c) as (...args: unknown[]) => unknown;
    (c as unknown as Record<string, unknown>)[m] = (...args: unknown[]) => {
      touch();
      return orig(...args);
    };
  }
  const ping = setInterval(() => {
    const now = Date.now();
    if (now - lastUse > 90_000 || now - lastQuery < 4_000) return;
    lastQuery = now;
    rawExecute("select 1").catch(() => {});
  }, 4_000);
  ping.unref?.();
}

// Reuse one client across hot reloads in dev and across invocations in a warm lambda.
const client = globalForDb.__libsql ?? makeClient();
export const db: DB = globalForDb.__db ?? drizzle(client, { schema });

if (process.env.NODE_ENV !== "production") {
  globalForDb.__libsql = client;
  globalForDb.__db = db;
}

export { schema };
