import { describe, expect, it } from "vitest";
import { setLocale, t } from "@/i18n";
import { filterQuery, splitFilters } from "./filters";
import { idFromTimestamp } from "@/utils/snowflake";
import { activeFilter, queryFromTokens, tokenize, type SearchResolver } from "./tokenizer";

const USERS: Record<string, string> = { alice: "111111111111111111", bob: "222222222222222222" };
const resolver: SearchResolver = {
  currentUserId: "999999999999999999",
  findUser: (name) => USERS[name.toLowerCase()] ?? null,
  findChannels: (name) => (name === "general" ? ["333333333333333333"] : name === "off topic" ? ["444444444444444444"] : []),
  now: () => new Date(2026, 11, 15, 12),
};

const types = (q: string) => tokenize(q, resolver).map((t) => t.type);
const query = (q: string) => queryFromTokens(tokenize(q, resolver));

describe("tokenize", () => {
  it("pairs filters with the answer right after them", () => {
    expect(types("from:alice hello")).toEqual(["FILTER_FROM", "ANSWER_USERNAME_FROM", "NON_TOKEN"]);
  });

  it("leaves an answer as text when the user is unknown", () => {
    expect(types("from:nobody")).toEqual(["FILTER_FROM", "NON_TOKEN"]);
  });

  it("accepts an answer after a space but not a second word", () => {
    expect(types("mentions: bob x")).toEqual(["FILTER_MENTIONS", "ANSWER_USERNAME_MENTIONS", "NON_TOKEN"]);
  });

  it("matches filter words case-insensitively and inside text", () => {
    expect(types("FROM:@me")).toEqual(["FILTER_FROM", "ANSWER_USERNAME_FROM"]);
    expect(types("xin:general")).toEqual(["NON_TOKEN", "FILTER_IN", "ANSWER_IN"]);
  });
});

describe("queryFromTokens", () => {
  it("collects users, has, pinned and content", () => {
    expect(query("hello from:alice from:bob has:image pinned:true world")).toEqual({
      content: "hello  world",
      author_id: [USERS.alice, USERS.bob],
      has: ["image"],
      pinned: [true],
    });
  });

  it("keeps negated has values", () => {
    expect(query("has:-link")).toEqual({ has: ["-link"] });
  });

  it("resolves quoted channel names and @me", () => {
    expect(query('in:"off topic" mentions:@me')).toEqual({ channel_id: ["444444444444444444"], mentions: ["999999999999999999"] });
  });

  it("turns dates into snowflake bounds like the client", () => {
    const day = new Date(2026, 0, 2).getTime();
    expect(query("before:2026-01-02")).toEqual({ max_id: idFromTimestamp(day) });
    expect(query("after:2026-01-01")).toEqual({ min_id: idFromTimestamp(day) });
    expect(query("during:2026-01-02")).toEqual({ min_id: idFromTimestamp(day), max_id: idFromTimestamp(new Date(2026, 0, 3).getTime()) });
    expect(query("on:yesterday")).toEqual({
      min_id: idFromTimestamp(new Date(2026, 11, 14).getTime()),
      max_id: idFromTimestamp(new Date(2026, 11, 15).getTime()),
    });
  });

  it("keeps typed-only filters and relative dates when removing a sender in the dialog", () => {
    const input = 'hello from:alice has:-link in:"off topic" during:yesterday fileType:png world';
    const { terms, rest } = splitFilters(tokenize(input, resolver), "guild", false);
    const edited = filterQuery(terms.filter((term) => term.field !== "FROM"), rest);
    expect(query(edited)).toEqual(query('has:-link in:"off topic" during:yesterday hello fileType:png world'));
    expect(query(filterQuery([], rest))).toEqual({ content: "hello world", attachment_extension: ["png"] });
  });

  it("does not clear private or out-of-scope filters that the dialog hides", () => {
    const tokens = tokenize('in:"off topic" from:alice mentions:@me has:image', resolver);
    const hidden = splitFilters(tokens, "allDMs", true);
    expect(hidden.terms.map((term) => term.field)).toEqual(["HAS"]);
    expect(query(hidden.rest)).toEqual({ channel_id: ["444444444444444444"], author_id: [USERS.alice], mentions: [resolver.currentUserId] });
    expect(query(splitFilters(tokens, "dm", false).rest)).toEqual({ channel_id: ["444444444444444444"] });
  });

  it("uses the current language and local calendar week for date ranges", async () => {
    try {
      await setLocale("de");
      expect(query(`${t("h2NzSd")}:März`)).toEqual({
        min_id: idFromTimestamp(new Date(2026, 2, 1).getTime()), max_id: idFromTimestamp(new Date(2026, 3, 1).getTime()),
      });
      expect(query(`${t("h2NzSd")}:${t("FvBj/6")}`)).toEqual({
        min_id: idFromTimestamp(new Date(2026, 11, 14).getTime()), max_id: idFromTimestamp(new Date(2026, 11, 21).getTime()),
      });
    } finally { await setLocale("en-US"); }
    expect(query("on:2024-02")).toEqual({
      min_id: idFromTimestamp(new Date(2024, 1, 1).getTime()), max_id: idFromTimestamp(new Date(2024, 2, 1).getTime()),
    });
  });

  it("drops filters without an answer and invalid dates", () => {
    expect(query("from: before:2026-13-40")).toEqual({ content: "2026-13-40" });
    expect(query("after:constructor")).toEqual({ content: "constructor" });
  });
});

describe("activeFilter", () => {
  it("reports the filter the caret follows", () => {
    const q = "hi from:al";
    const a = activeFilter(tokenize(q, resolver), q.length);
    expect(a.filter?.type).toBe("FILTER_FROM");
    expect(a.text).toBe("al");
  });

  it("replaces a whole answer when the caret is in its middle and completes quoted names", () => {
    const q = 'in:"off topic" world';
    const active = activeFilter(tokenize(q, resolver), 8);
    expect(active.text).toBe('"off');
    expect(active.answer?.end).toBe(14);
    const partial = 'in: "off to';
    expect(activeFilter(tokenize(partial, resolver), partial.length)).toMatchObject({ filter: { type: "FILTER_IN" }, text: '"off to' });
  });

  it("reports plain text after a finished answer", () => {
    const q = "from:alice wor";
    expect(activeFilter(tokenize(q, resolver), q.length)).toMatchObject({ filter: null, text: "wor" });
  });
});
