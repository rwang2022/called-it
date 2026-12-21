import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import type { Source } from "../db/schema";
import { clampConfidence } from "../engine/rules";
import {
  NOT_YET,
  PREDICT_SYSTEM,
  RESOLVE_SYSTEM,
  SKIP,
  VOID,
  blindReason,
  emptyResearch,
  groundSources,
  hasEvidence,
  noteResearch,
  optionKeys,
  predictTool,
  renderBet,
  resolveTool,
  searchPending,
  webSearchTool,
  type BetBrief,
  type Research,
} from "./brief";

export type { BetBrief } from "./brief";

/**
 * Picks use Sonnet: forecasting quality is what gets scored. Resolving is a
 * lookup that players can dispute, so it runs on Haiku at a fraction of the
 * price. CLAUDE_PREDICT_MODEL / CLAUDE_RESOLVE_MODEL override each job
 * (CLAUDE_MODEL still sets the pick model).
 */
export const CLAUDE_MODEL = process.env.CLAUDE_MODEL || "claude-sonnet-5-5";
const PREDICT_MODEL = process.env.CLAUDE_PREDICT_MODEL || CLAUDE_MODEL;
const RESOLVE_MODEL = process.env.CLAUDE_RESOLVE_MODEL || "claude-haiku-5-5";

/** Dev-only stand-in so the full Claude flow can be exercised without an API key. */
const mockMode = () => process.env.NODE_ENV === "development" && process.env.CLAUDE_MOCK === "1";

export const claudeEnabled = () =>
  process.env.CLAUDE_DISABLED !== "1" &&
  (mockMode() || Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN));

let _client: Anthropic | null = null;
// maxRetries: the SDK retries 429/5xx/timeouts with exponential backoff.
const client = () => (_client ??= new Anthropic({ timeout: 240_000, maxRetries: 2 }));

/**
 * `inputTokens` is every input token the API processed, cached or not (cache
 * reads bill at about a tenth); `cachedInputTokens` is the cache-read share.
 */
export type Usage = { inputTokens: number; cachedInputTokens: number; outputTokens: number; searches: number; searchErrors: string[] };

/** Claude's research came back empty or failed, so it must not answer. The job retries, then sits out. */
export class BlindRunError extends Error {
  /** Player-facing: finishes "Claude sat this one out: …". */
  readonly reason: string;
  constructor(public usage: Usage) {
    const reason = blindReason(usage.searchErrors, usage.searches);
    const codes = usage.searchErrors.length ? ` (${[...new Set(usage.searchErrors)].join(", ")})` : "";
    super(`Research failed: ${reason}${codes}, so Claude did not answer`);
    this.reason = reason;
  }
}

const PredictionSchema = z.object({
  pick: z.string(),
  p: z.number().int(),
  why: z.string().min(1).max(2000),
  urls: z.array(z.string().max(2000)).max(8),
});

const ResolutionSchema = z.object({
  verdict: z.string(),
  why: z.string().min(1).max(2000),
  urls: z.array(z.string().max(2000)).max(8),
});

type Job = { model: string; system: string; effort: "low" | "medium"; maxTokens: number; tool: Anthropic.Beta.BetaTool };

/** Server-side refusal fallbacks exist for Sonnet/Opus/Fable, not Haiku. */
const fallbackParams = (model: string) =>
  model.includes("haiku") ? {} : { betas: ["server-side-fallback-2026-07-01"] as Anthropic.Beta.AnthropicBeta[], fallbacks: "default" as const };

const MAX_TURNS = 4;

/**
 * One research-then-answer exchange. Usually a single request: searches run
 * server-side inside it. Extra turns (pause_turn, an answer given before the
 * research, a nudge if Claude forgets to answer) re-read the history from the prompt cache instead of paying for it again.
 */
async function run(job: Job, prompt: string) {
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: prompt }];
  const usage: Usage = { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0, searches: 0, searchErrors: [] };
  const research: Research = emptyResearch();
  let container: string | undefined;

  for (let turn = 0; turn < MAX_TURNS; turn++) {
    const res = await client().beta.messages.create({
      model: job.model,
      max_tokens: job.maxTokens,
      ...fallbackParams(job.model),
      output_config: { effort: job.effort },
      cache_control: { type: "ephemeral" },
      ...(container ? { container } : {}),
      system: job.system,
      tools: [webSearchTool, job.tool],
      messages,
    });
    const u = res.usage;
    usage.inputTokens += u.input_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
    usage.cachedInputTokens += u.cache_read_input_tokens ?? 0;
    usage.outputTokens += u.output_tokens;
    usage.searches += u.server_tool_use?.web_search_requests ?? 0;
    container = res.container?.id ?? container;
    noteResearch(research, res.content);
    usage.searchErrors = research.errors;

    if (res.stop_reason === "refusal") throw new Error("Claude declined this request");
    const call = res.content.find(
      (b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use" && b.name === job.tool.name,
    );
    if (call) {
      if (res.stop_reason === "max_tokens") throw new Error("Response was cut off");
      const pending = searchPending(res.content);
      const unsearched = usage.searches === 0 && research.errors.length === 0 && research.ok === 0;
      if ((pending || unsearched) && turn < MAX_TURNS - 1) {
        // Answered before the research was in. Turn the answer down; a held-back search runs
        // on the next request, which must carry tool_results only.
        messages.push({ role: "assistant", content: res.content });
        messages.push({
          role: "user",
          content: res.content
            .filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use")
            .map((b) => ({
              type: "tool_result" as const,
              tool_use_id: b.id,
              is_error: true,
              content: pending
                ? "Not recorded: your search hadn't finished. Read its results, then call answer again."
                : "Not recorded: you haven't searched yet. Search first, then call answer again.",
            })),
        });
        continue;
      }
      // Zero blind answers: no evidence, no answer, whatever Claude says.
      if (!hasEvidence(research, usage.searches)) throw new BlindRunError(usage);
      return { input: call.input, usage, research };
    }
    messages.push({ role: "assistant", content: res.content });
    if (res.stop_reason === "pause_turn") continue;
    if (res.stop_reason === "max_tokens") throw new Error("Response was cut off");
    messages.push({ role: "user", content: `Call ${job.tool.name} now.` });
  }
  if (!hasEvidence(research, usage.searches)) throw new BlindRunError(usage);
  throw new Error("Claude did not submit an answer");
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const MOCK_USAGE: Usage = { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0, searches: 0, searchErrors: [] };

export type Prediction =
  | { verdict: "pick"; optionId: string; probability: number; reasoning: string; sources: Source[]; usage: Usage }
  | { verdict: "skip"; reasoning: string; usage: Usage };

/** A researched pick, or a deliberate skip when the research found nothing to go on. Throws BlindRunError if research failed. */
export async function predictBet(b: BetBrief): Promise<Prediction> {
  if (mockMode()) {
    await sleep(4000);
    return {
      verdict: "pick",
      optionId: b.options[0].id,
      probability: 61,
      reasoning: `(Mock Claude) Picking “${b.options[0].label}” for testing. Set ANTHROPIC_API_KEY to get real, researched picks.`,
      sources: [{ title: "Mock source", url: "https://example.com" }],
      usage: MOCK_USAGE,
    };
  }
  const keys = optionKeys(b.options.length);
  const { input, usage, research } = await run(
    { model: PREDICT_MODEL, system: PREDICT_SYSTEM, effort: "medium", maxTokens: 16000, tool: predictTool(b.options.length) },
    renderBet(b),
  );
  const parsed = PredictionSchema.parse(input);
  if (parsed.pick === SKIP) return { verdict: "skip", reasoning: parsed.why.trim(), usage };
  const i = keys.indexOf(parsed.pick);
  if (i < 0) throw new Error("Claude picked an unknown option");
  return {
    verdict: "pick",
    optionId: b.options[i].id,
    probability: clampConfidence(parsed.p, b.options.length > 2 ? "multi" : "binary", b.options.length),
    reasoning: parsed.why.trim(),
    sources: groundSources(parsed.urls, research),
    usage,
  };
}

export type Resolution =
  | { verdict: "option"; optionId: string; explanation: string; sources: Source[]; usage: Usage }
  | { verdict: "void"; explanation: string; sources: Source[]; usage: Usage }
  | { verdict: "not_yet"; explanation: string; sources: Source[]; usage: Usage };

export async function resolveBet(b: BetBrief): Promise<Resolution> {
  if (mockMode()) {
    await sleep(4000);
    return {
      verdict: "option",
      optionId: b.options[0].id,
      explanation: `(Mock Claude) Calling “${b.options[0].label}” for testing.`,
      sources: [{ title: "Mock source", url: "https://example.com" }],
      usage: MOCK_USAGE,
    };
  }
  const keys = optionKeys(b.options.length);
  // Resolving is a lookup, so it runs at low effort.
  const { input, usage, research } = await run(
    { model: RESOLVE_MODEL, system: RESOLVE_SYSTEM, effort: "low", maxTokens: 16000, tool: resolveTool(b.options.length) },
    renderBet(b),
  );
  const parsed = ResolutionSchema.parse(input);
  const base = { explanation: parsed.why.trim(), sources: groundSources(parsed.urls, research), usage };
  if (parsed.verdict === VOID) return { verdict: "void", ...base };
  if (parsed.verdict === NOT_YET) return { verdict: "not_yet", ...base };
  const i = keys.indexOf(parsed.verdict);
  if (i < 0) throw new Error("Claude returned an unknown option");
  return { verdict: "option", optionId: b.options[i].id, ...base };
}
