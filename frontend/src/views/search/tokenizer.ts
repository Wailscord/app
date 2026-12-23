import { getLocale, t, type MessageKey } from "@/i18n";
import { dateFormatter } from "@/i18n/format";
import { idFromTimestamp } from "@/utils/snowflake";

export type TokenType =
  | "NON_TOKEN"
  | `FILTER_${FilterName}`
  | `ANSWER_${AnswerName}`;
export type FilterName = "FROM" | "MENTIONS" | "HAS" | "LINK_FROM" | "FILE_TYPE" | "FILE_NAME" | "BEFORE" | "ON" | "AFTER" | "IN" | "PINNED" | "AUTHOR_TYPE";
type AnswerName =
  | "USERNAME_FROM"
  | "USERNAME_MENTIONS"
  | "HAS"
  | "LINK_FROM"
  | "FILE_TYPE"
  | "FILE_NAME"
  | "BEFORE"
  | "ON"
  | "AFTER"
  | "IN"
  | "PINNED"
  | "AUTHOR_TYPE";

export class Token {
  readonly match: string[];
  start: number;
  readonly type: TokenType;
  readonly data = new Map<string, unknown>();

  constructor(match: string[], start: number, type: TokenType) {
    this.match = match;
    this.start = start;
    this.type = type;
  }

  get length(): number {
    return this.match[0]?.length ?? 0;
  }

  get end(): number {
    return this.start + this.length;
  }

  full(): string {
    return this.match[0] ?? "";
  }

  group(i: number): string | undefined {
    return this.match[i];
  }
}

export interface SearchResolver {
  currentUserId: string | null;
  findUser(username: string, discriminator?: string): string | null;
  findChannels(name: string): string[];
  now?: () => Date;
}

interface Rule {
  type: TokenType;
  regex: RegExp;
  follows?: TokenType[];
  validate?: (token: Token, r: SearchResolver) => boolean;
  queryKey?: string;
}

const SNOWFLAKE = /^\d{17,20}$/;
const USER_ANSWER = /^(?:\s*(\d{17,20}|@me|([^@#:]+)#([0-9]{4})|([a-z0-9_.]{2,32})))/i;
const IN_ANSWER = /^(?:\s*#?((?:"(\\\\|\\"|[^\\"])*")|(?:[^\s]+)))/i;
const WORD_ANSWER = /^(?:\s*([^\s]+))/;
const PINNED_ANSWER = /^\s*(true|false)/i;

const escape = (s: string) => s.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const HAS_VALUES: [MessageKey, string][] = [
  ["TNLcpx", "image"],
  ["XM9XGP", "video"],
  ["ZNR2fi", "link"],
  ["AV/v6i", "file"],
  ["20uQR3", "embed"],
  ["F8Wf0e", "sound"],
  ["L4lxyE", "poll"],
  ["PJgX2h", "sticker"],
  ["nrpA5E", "snapshot"],
];
export const AUTHOR_TYPES: [MessageKey, string][] = [
  ["tPZo4p", "user"],
  ["JL7sRS", "bot"],
  ["WjkIKU", "webhook"],
];

function oneOf(words: string[]): RegExp {
  const sorted = words.toSorted((a, b) => b.length - a.length).map(escape);
  return new RegExp(`^(?:\\s*(-?(?:${sorted.join("|")})))`, "i");
}

function mapped(key: string, table: [MessageKey, string][]) {
  return (token: Token) => {
    const word = token.group(1) ?? "";
    const negated = word.startsWith("-");
    const plain = (negated ? word.slice(1) : word).toLowerCase();
    const value = table.find(([k]) => t(k).toLowerCase() === plain)?.[1];
    if (value == null) return false;
    token.data.set(key, negated ? `-${value}` : value);
    return true;
  };
}

function validateUser(token: Token, r: SearchResolver): boolean {
  const raw = token.group(1) ?? "";
  let id: string | null;
  if (SNOWFLAKE.test(raw)) id = raw;
  else if (raw === "@me") id = r.currentUserId;
  else if (token.group(4) != null) id = r.findUser(token.group(4) ?? "");
  else id = r.findUser(token.group(2) ?? "", token.group(3));
  if (id == null) return false;
  token.data.set("userId", id);
  return true;
}

function startOf(d: Date, unit: "day" | "week" | "month" | "year"): Date {
  const out = new Date(d.getFullYear(), unit === "year" ? 0 : d.getMonth(), unit === "month" || unit === "year" ? 1 : d.getDate());
  if (unit === "week") out.setDate(out.getDate() - (out.getDay() + 7 - calendar().firstDay) % 7);
  return out;
}

function add(d: Date, unit: "day" | "week" | "month" | "year", n: number): Date {
  const out = new Date(d);
  if (unit === "day") out.setDate(out.getDate() + n);
  else if (unit === "week") out.setDate(out.getDate() + 7 * n);
  else if (unit === "month") out.setMonth(out.getMonth() + n);
  else out.setFullYear(out.getFullYear() + n);
  return out;
}

let dates: { locale: string; months: string[]; weekdays: string[]; relative: string[]; firstDay: number } | undefined;

function calendar() {
  const locale = getLocale();
  if (dates?.locale === locale) return dates;
  const month = dateFormatter(locale, "searchMonth", { month: "long" });
  const weekday = dateFormatter(locale, "searchWeekday", { weekday: "long" });
  const region = new Intl.Locale(locale) as Intl.Locale & { getWeekInfo?(): { firstDay: number }; weekInfo?: { firstDay: number } };
  const week = region.getWeekInfo?.() ?? region.weekInfo;
  dates = {
    locale,
    firstDay: week ? week.firstDay % 7 : /^(en-US|pt-BR|ja|ko|zh-TW|th|hi|id|es-419)$/.test(locale) ? 0 : 1,
    months: Array.from({ length: 12 }, (_, i) => month.format(new Date(2020, i, 1)).toLowerCase()),
    weekdays: Array.from({ length: 7 }, (_, i) => weekday.format(new Date(2020, 10, 1 + i)).toLowerCase()),
    relative: [t("HYiVEQ"), t("cu86KC"), t("FvBj/6"), t("20uWCw"), t("dXC/hn")].map((s) => s.toLowerCase()),
  };
  return dates;
}

export function dateWords(now = new Date()): string[] {
  const years = Array.from({ length: now.getFullYear() - 2015 + 1 }, (_, i) => String(2015 + i));
  const { months, weekdays, relative } = calendar();
  return [...relative, ...months, ...weekdays, ...years];
}

export function dateRange(text: string, now = new Date()): [Date, Date] | null {
  const word = text.trim().toLowerCase();
  const { months, weekdays, relative, firstDay } = calendar();
  const unit = (["day", "day", "week", "month", "year"] as const)[relative.indexOf(word)];
  if (unit != null) {
    const start = startOf(now, unit);
    if (word === relative[1]) return [add(start, "day", -1), start];
    return [start, add(start, unit, 1)];
  }
  const month = months.indexOf(word);
  if (month >= 0) {
    const s = new Date(now.getFullYear(), month, 1);
    return [s, add(s, "month", 1)];
  }
  const weekday = weekdays.indexOf(word);
  if (weekday >= 0) {
    const s = add(startOf(now, "week"), "day", (weekday + 7 - firstDay) % 7);
    return [s, add(s, "day", 1)];
  }
  if (/^\d{4}$/.test(word)) {
    const s = new Date(Number(word), 0, 1);
    return [s, add(s, "year", 1)];
  }
  const m = /^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?$/.exec(word);
  if (m == null) return null;
  const s = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3] ?? 1));
  if (s.getMonth() !== Number(m[2]) - 1) return null;
  return [s, add(s, m[3] == null ? "month" : "day", 1)];
}

function validateDate(mode: "before" | "on" | "after") {
  return (token: Token, r: SearchResolver) => {
    const range = dateRange(token.full(), r.now?.() ?? new Date());
    if (range == null) return false;
    let [start, end]: [Date | null, Date | null] = range;
    if (mode === "before") [start, end] = [null, start];
    else if (mode === "after") [start, end] = [end, null];
    token.data.set("start", start);
    token.data.set("end", end);
    return true;
  };
}

function validateIn(token: Token, r: SearchResolver): boolean {
  let name = token.group(1) ?? "";
  if (SNOWFLAKE.test(name)) {
    token.data.set("channelIds", [name]);
    return true;
  }
  if (name.startsWith('"') && name.endsWith('"')) name = name.slice(1, -1).replaceAll(/\\(.)/g, "$1");
  const ids = r.findChannels(name);
  if (ids.length === 0) return false;
  token.data.set("channelIds", ids);
  return true;
}

function filter(name: FilterName, key: MessageKey, alt?: MessageKey): Rule {
  const words = alt == null ? escape(t(key)) : `(${escape(t(alt))}|${escape(t(key))})`;
  return { type: `FILTER_${name}`, regex: new RegExp(`^${words}:`, "i") };
}

export const FILTER_KEYS: [FilterName, MessageKey][] = [
  ["FROM", "1TUdFo"],
  ["MENTIONS", "i96lO+"],
  ["HAS", "CqCvir"],
  ["BEFORE", "qZ+7BA"],
  ["ON", "h2NzSd"],
  ["AFTER", "KSDx7M"],
  ["IN", "WNpFHa"],
  ["PINNED", "0B74eY"],
  ["AUTHOR_TYPE", "us8IQi"],
  ["LINK_FROM", "RpRAZD"],
  ["FILE_TYPE", "TMNjFm"],
  ["FILE_NAME", "5xtLRC"],
];

let cachedRules: { locale: string; all: Rule[]; plain: Rule[] } | undefined;

function rules() {
  const locale = getLocale();
  if (cachedRules?.locale === locale) return cachedRules;
  const hasWords = HAS_VALUES.map(([k]) => t(k));
  const authorWords = AUTHOR_TYPES.map(([k]) => t(k));
  const { months, weekdays, relative } = calendar();
  const words = [...months, ...weekdays, ...relative].sort((a, b) => b.length - a.length).map(escape);
  const date = new RegExp(`^\\s*(\\d{4}(?:-\\d{1,2}){0,2}|${words.join("|")})(?=\\s|$)`, "i");
  const all: Rule[] = [
    filter("FROM", "1TUdFo"),
    { type: "ANSWER_USERNAME_FROM", follows: ["FILTER_FROM"], regex: USER_ANSWER, validate: validateUser, queryKey: "author_id" },
    filter("MENTIONS", "i96lO+"),
    { type: "ANSWER_USERNAME_MENTIONS", follows: ["FILTER_MENTIONS"], regex: USER_ANSWER, validate: validateUser, queryKey: "mentions" },
    filter("HAS", "CqCvir"),
    { type: "ANSWER_HAS", follows: ["FILTER_HAS"], regex: oneOf(hasWords), validate: mapped("has", HAS_VALUES), queryKey: "has" },
    filter("LINK_FROM", "RpRAZD"),
    { type: "ANSWER_LINK_FROM", follows: ["FILTER_LINK_FROM"], regex: WORD_ANSWER, queryKey: "link_hostname" },
    filter("FILE_TYPE", "TMNjFm"),
    { type: "ANSWER_FILE_TYPE", follows: ["FILTER_FILE_TYPE"], regex: WORD_ANSWER, queryKey: "attachment_extension" },
    filter("FILE_NAME", "5xtLRC"),
    { type: "ANSWER_FILE_NAME", follows: ["FILTER_FILE_NAME"], regex: WORD_ANSWER, queryKey: "attachment_filename" },
    filter("BEFORE", "qZ+7BA"),
    filter("ON", "h2NzSd", "tIxkOo"),
    filter("AFTER", "KSDx7M"),
    { type: "ANSWER_BEFORE", follows: ["FILTER_BEFORE"], regex: date, validate: validateDate("before") },
    { type: "ANSWER_ON", follows: ["FILTER_ON"], regex: date, validate: validateDate("on") },
    { type: "ANSWER_AFTER", follows: ["FILTER_AFTER"], regex: date, validate: validateDate("after") },
    filter("IN", "WNpFHa"),
    { type: "ANSWER_IN", follows: ["FILTER_IN"], regex: IN_ANSWER, validate: validateIn, queryKey: "channel_id" },
    filter("PINNED", "0B74eY"),
    {
      type: "ANSWER_PINNED",
      follows: ["FILTER_PINNED"],
      regex: PINNED_ANSWER,
      queryKey: "pinned",
      validate: (tok) => {
        tok.data.set("pinned", tok.group(1)?.toLowerCase() === "true");
        return true;
      },
    },
    filter("AUTHOR_TYPE", "us8IQi"),
    {
      type: "ANSWER_AUTHOR_TYPE",
      follows: ["FILTER_AUTHOR_TYPE"],
      regex: oneOf(authorWords),
      validate: mapped("author_type", AUTHOR_TYPES),
      queryKey: "author_type",
    },
  ];
  cachedRules = { locale, all, plain: all.filter((rule) => rule.follows == null) };
  return cachedRules;
}

function firstMatch(input: string, list: Rule[], at: number, r: SearchResolver): Token | null {
  for (const rule of list) {
    const m = rule.regex.exec(input);
    if (m == null) continue;
    const token = new Token([...m], at, rule.type);
    if (rule.validate != null && !rule.validate(token, r)) continue;
    return token;
  }
  return null;
}

export function tokenize(query: string, r: SearchResolver): Token[] {
  const { all, plain } = rules();
  const out: Token[] = [];
  let rest = query;
  let pending = "";
  let offset = 0;
  let prev: Token | null = null;
  while (rest.length > 0) {
    const at = offset + pending.length;
    let token: Token | null = null;
    if (prev?.type.startsWith("FILTER_") && prev.end === at) {
      const followers = all.filter((x) => x.follows?.includes(prev?.type ?? "NON_TOKEN") === true);
      token = firstMatch(rest, followers, at, r);
    }
    token ??= firstMatch(rest, plain, at, r);
    if (token == null) {
      pending += rest[0];
      rest = rest.slice(1);
      continue;
    }
    if (pending !== "") out.push(new Token([pending], offset, "NON_TOKEN"));
    out.push(token);
    prev = token;
    offset += token.length + pending.length;
    rest = rest.slice(token.length);
    pending = "";
  }
  if (pending !== "") out.push(new Token([pending], offset, "NON_TOKEN"));
  return out;
}

const QUERY_KEYS: Partial<Record<TokenType, string>> = Object.fromEntries(
  rules().all.flatMap((x) => (x.queryKey == null ? [] : [[x.type, x.queryKey]])),
);

export type SearchQueryValues = Record<string, string | boolean | (string | boolean)[]>;

export function queryFromTokens(tokens: Token[]): SearchQueryValues {
  const sets = new Map<string, Set<string | boolean>>();
  const out: SearchQueryValues = {};
  for (const tok of tokens) {
    if (tok.type.startsWith("FILTER_")) continue;
    if (tok.type === "ANSWER_BEFORE" || tok.type === "ANSWER_ON" || tok.type === "ANSWER_AFTER") {
      const start = tok.data.get("start");
      const end = tok.data.get("end");
      if (start instanceof Date) out.min_id = idFromTimestamp(start.getTime());
      if (end instanceof Date) out.max_id = idFromTimestamp(end.getTime());
      continue;
    }
    const key = QUERY_KEYS[tok.type] ?? "content";
    const set = sets.get(key) ?? new Set();
    sets.set(key, set);
    switch (tok.type) {
      case "ANSWER_USERNAME_FROM":
      case "ANSWER_USERNAME_MENTIONS":
        set.add(String(tok.data.get("userId")));
        break;
      case "ANSWER_LINK_FROM":
      case "ANSWER_FILE_TYPE":
      case "ANSWER_FILE_NAME":
        set.add(tok.group(1) ?? "");
        break;
      case "ANSWER_IN":
        for (const id of (tok.data.get("channelIds") as string[] | undefined) ?? []) set.add(id);
        break;
      case "ANSWER_HAS":
        set.add(String(tok.data.get("has")));
        break;
      case "ANSWER_PINNED":
        set.add(tok.data.get("pinned") === true);
        break;
      case "ANSWER_AUTHOR_TYPE":
        set.add(String(tok.data.get("author_type")));
        break;
      default:
        set.add(tok.full().trim());
    }
  }
  for (const [k, v] of sets) out[k] = [...v];
  if (Array.isArray(out.content)) {
    const content = out.content.join(" ").trim();
    if (content === "") delete out.content;
    else out.content = content;
  }
  return out;
}

export function activeFilter(tokens: Token[], caret: number): { filter: Token | null; answer: Token | null; text: string } {
  for (let i = tokens.length - 1; i >= 0; i--) {
    const tok = tokens[i];
    if (tok.start > caret) continue;
    if (tok.type.startsWith("FILTER_") && tok.end === caret) return { filter: tok, answer: null, text: "" };
    if (tok.type.startsWith("ANSWER_") && tok.end >= caret) return { filter: tokens[i - 1] ?? null, answer: tok, text: tok.full().slice(0, caret - tok.start).trim() };
    if (tok.type === "NON_TOKEN" && tok.end >= caret) {
      const prev = tokens[i - 1];
      const word = tok.full().slice(0, caret - tok.start);
      if (prev?.type.startsWith("FILTER_") && prev.end === tok.start && (!/\s/.test(word.trimStart()) || (prev.type === "FILTER_IN" && /^\s*#?"(?:[^"\\]|\\.)*$/.test(word)))) {
        return { filter: prev, answer: null, text: word.trim() };
      }
      return { filter: null, answer: null, text: word.split(/\s/).at(-1) ?? "" };
    }
    return { filter: null, answer: null, text: "" };
  }
  return { filter: null, answer: null, text: "" };
}
