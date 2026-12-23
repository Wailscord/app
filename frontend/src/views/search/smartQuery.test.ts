import { expect, test } from "vitest";
import { emit } from "@/stores/dispatcher";
import { MAX_QUERY } from "@/stores/searchHistory";
import { searchResolver } from "./resolver";
import { followUp, searchQuestion } from "./smartQuery";
import { queryFromTokens, tokenize } from "./tokenizer";

const guild = "100";
const channel = "333333333333333333";
function parse(raw: string) {
  const tokens = tokenize(raw, searchResolver(guild));
  return searchQuestion(guild, raw, tokens, queryFromTokens(tokens));
}

test("questions retain repeated text on both sides of a filter", () => {
  const question = parse(`again in:${channel} again`);
  expect(question?.text.split(/\s+/)).toEqual(["again", "again"]);
  expect(question?.channelIds).toEqual([channel]);
  expect(question?.key).not.toBe(parse("again again")?.key);
});

test.each(["", " ", `in:${channel}`, "hello in:", "hello in:nothing-found", "hello from:unknown", "has:image hike",
  "before:2026-03-05 hike", "hike mentions:@me", "x".repeat(MAX_QUERY + 1)])("unsupported search stays keyword-only: %#", (raw) => {
  expect(parse(raw)).toBeUndefined();
});

test("follow-up cannot inject filters, overflow the input, or broaden renamed and ambiguous channels", () => {
  emit("READY", { user: { id: "1" }, guilds: [{ id: guild, owner_id: "1", joined_at: "2026-01-01",
    roles: [{ id: guild, permissions: "66560" }], members: [{ user_id: "1", roles: [] }],
    channels: [{ id: channel, name: "trip plans", type: 0 }, { id: "102", name: "other", type: 0 }],
  }] });
  const question = parse('hello in:"trip plans"');
  if (!question) throw new Error("Quoted channel did not resolve");
  expect(followUp(question, "Meet when?")).toBe('in:"trip plans" Meet when?');
  expect(followUp(question, "has:file Meet when?")).toBeUndefined();
  expect(followUp(question, "in:other Meet when?")).toBeUndefined();
  expect(followUp(question, "x".repeat(MAX_QUERY))).toBeUndefined();
  emit("CHANNEL_UPDATE", { guild_id: guild, id: "102", name: "trip plans" });
  expect(followUp(question, "Meet when?")).toBeUndefined();
  emit("CHANNEL_UPDATE", { guild_id: guild, id: channel, name: "archived" });
  expect(followUp(question, "Meet when?")).toBeUndefined();
});
