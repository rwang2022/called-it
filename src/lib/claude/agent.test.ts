import { beforeEach, describe, expect, it, vi } from "vitest";

const create = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    beta = { messages: { create } };
  },
}));

import { predictBet } from "./agent";

const bet = {
  title: "Will it rain in Paris on Friday?",
  description: null,
  criteria: null,
  category: "other",
  closesAt: new Date("2027-01-01T00:00:00Z"),
  resolvesAt: new Date("2027-01-02T00:00:00Z"),
  options: [
    { id: "yes", label: "Yes" },
    { id: "no", label: "No" },
  ],
};

const search = { type: "server_tool_use", id: "srv1", name: "web_search", input: { query: "q" } };
const found = {
  type: "web_search_tool_result",
  tool_use_id: "srv1",
  content: [{ type: "web_search_result", url: "https://a.example/x", title: "A" }],
};
const answer = (id: string, pick: string) => ({
  type: "tool_use",
  id,
  name: "answer",
  input: { pick, p: 70, why: "Because.", urls: ["https://a.example/x"] },
});
const reply = (content: unknown[], searches: number) => ({
  content,
  stop_reason: "tool_use",
  usage: { input_tokens: 1, output_tokens: 1, server_tool_use: { web_search_requests: searches } },
});
/** The messages array is reused between turns, so copy it as each request is made. */
const sent: { role: string; content: unknown }[][] = [];
const script = (...replies: unknown[]) =>
  create.mockImplementation(async (req: { messages: { role: string; content: unknown }[] }) => {
    sent.push([...req.messages]);
    return replies[sent.length - 1] ?? replies.at(-1);
  });

describe("answering before the research is in", () => {
  beforeEach(() => {
    create.mockReset();
    sent.length = 0;
  });

  it("takes a researched answer in one request", async () => {
    script(reply([search, found, answer("t1", "A")], 1));
    expect(await predictBet(bet)).toMatchObject({ verdict: "pick", optionId: "yes", sources: [{ url: "https://a.example/x" }] });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("lets a held-back search run, then takes the second answer", async () => {
    script(reply([search, answer("t1", "A")], 0), reply([found, answer("t2", "B")], 1));
    expect(await predictBet(bet)).toMatchObject({ verdict: "pick", optionId: "no" });
    // The API rejects the follow-up if it holds anything besides tool_results.
    expect(sent[1].at(-1)).toMatchObject({ role: "user", content: [{ type: "tool_result", tool_use_id: "t1" }] });
    expect(sent[1].at(-1)!.content).toHaveLength(1);
  });

  it("sends Claude back to search when it answers without searching", async () => {
    script(reply([answer("t1", "A")], 0), reply([search, found, answer("t2", "B")], 1));
    expect(await predictBet(bet)).toMatchObject({ optionId: "no" });
  });

  it("never accepts a blind answer, however often it's given", async () => {
    script(reply([answer("t1", "A")], 0));
    await expect(predictBet(bet)).rejects.toMatchObject({ reason: "it never got a web search to run" });
    expect(create).toHaveBeenCalledTimes(4);
  });

  it("fails straight away, with the reason, when the search service errors", async () => {
    script(reply([search, { ...found, content: { error_code: "too_many_requests" } }, answer("t1", "A")], 0));
    await expect(predictBet(bet)).rejects.toMatchObject({ reason: "web search was rate-limited" });
    expect(create).toHaveBeenCalledTimes(1);
  });
});
