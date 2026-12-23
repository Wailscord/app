import { Fragment, createElement, type ReactNode } from "react";
import { hourCycle } from "./clock";

export type MessageNode =
  | string
  | [1, string]
  | [2, string, string?]
  | [3, string, string?]
  | [4, string, string?]
  | [5, string, MessageOptions]
  | [6, string, MessageOptions, number, "cardinal" | "ordinal"]
  | [7]
  | [8, string, MessageList, MessageList?];

export interface MessageList extends Array<MessageNode> {}

export type MessageAST = MessageList;

export interface MessageOptions {
  [selector: string]: MessageList;
}

export type TagHandler = (children: ReactNode, key: string, extra?: string) => ReactNode;

export type FormatValue = string | number | Date | ReactNode | TagHandler | null | undefined;
export type FormatValues = Record<string, FormatValue>;

const pluralRules = new Map<string, Intl.PluralRules>();
const numberFormats = new Map<string, Intl.NumberFormat>();
const dateFormats = new Map<string, Intl.DateTimeFormat>();

const DATE_STYLES: Record<string, Intl.DateTimeFormatOptions> = {
  short: { month: "numeric", day: "numeric", year: "2-digit" },
  medium: { month: "short", day: "numeric", year: "numeric" },
  long: { month: "long", day: "numeric", year: "numeric" },
  full: { weekday: "long", month: "long", day: "numeric", year: "numeric" },
};

const TIME_STYLES: Record<string, Intl.DateTimeFormatOptions> = {
  short: { hour: "numeric", minute: "numeric" },
  medium: { hour: "numeric", minute: "numeric", second: "numeric" },
  long: { hour: "numeric", minute: "numeric", second: "numeric", timeZoneName: "short" },
  full: { hour: "numeric", minute: "numeric", second: "numeric", timeZoneName: "short" },
};

const SKELETON_FIELDS: [RegExp, Intl.DateTimeFormatOptions][] = [
  [/^y+/, { year: "numeric" }],
  [/^MMMM/, { month: "long" }],
  [/^MMM/, { month: "short" }],
  [/^MM?/, { month: "numeric" }],
  [/^dd?/, { day: "numeric" }],
  [/^EEEE/, { weekday: "long" }],
  [/^E+/, { weekday: "short" }],
  [/^[hH]+/, { hour: "numeric" }],
  [/^m+/, { minute: "2-digit" }],
  [/^s+/, { second: "2-digit" }],
];

function dateOptions(style: string | undefined, presets: Record<string, Intl.DateTimeFormatOptions>) {
  if (style == null) return presets.medium;
  const preset = presets[style];
  if (preset != null) return preset;
  let rest = style.replace(/^::/, "");
  const options: Intl.DateTimeFormatOptions = {};
  while (rest.length > 0) {
    const field = SKELETON_FIELDS.find(([re]) => re.test(rest));
    if (field == null) {
      rest = rest.slice(1);
      continue;
    }
    Object.assign(options, field[1]);
    rest = rest.replace(field[0], "");
  }
  return options;
}

function cached<T>(map: Map<string, T>, key: string, make: () => T): T {
  let v = map.get(key);
  if (v === undefined) {
    v = make();
    map.set(key, v);
  }
  return v;
}

function toNumber(v: FormatValue): number {
  return typeof v === "number" ? v : Number(v);
}

export function dateFormatter(locale: string, key: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const cycle = options.hour || options.timeStyle ? hourCycle : undefined;
  return cached(dateFormats, `${locale}|${key}|${cycle}`, () =>
    new Intl.DateTimeFormat(locale, { ...options, hourCycle: cycle }),
  );
}

function formatDate(locale: string, v: FormatValue, options: Intl.DateTimeFormatOptions, key: string): string {
  return dateFormatter(locale, key, options).format(v instanceof Date ? v : toNumber(v));
}

function selectBranch(node: [5, string, MessageOptions], values: FormatValues): MessageNode[] {
  const v = String(values[node[1]] ?? "other");
  return Object.hasOwn(node[2], v) ? node[2][v] : node[2].other ?? [];
}

function pluralBranch(
  locale: string,
  node: [6, string, MessageOptions, number, "cardinal" | "ordinal"],
  values: FormatValues,
): MessageNode[] {
  const n = toNumber(values[node[1]]);
  const exact = node[2][`=${n}`];
  if (exact != null) return exact;
  const rules = cached(pluralRules, `${locale}|${node[4]}`, () => new Intl.PluralRules(locale, { type: node[4] }));
  return node[2][rules.select(n - node[3])] ?? node[2].other ?? [];
}

interface Ctx {
  locale: string;
  values: FormatValues;
  pound: number | null;
  rich: boolean;
  keySeq: number;
}

function formatNumber(locale: string, n: number): string {
  return cached(numberFormats, locale, () => new Intl.NumberFormat(locale)).format(n);
}

function renderNode(node: MessageNode, ctx: Ctx): ReactNode {
  if (typeof node === "string") return node;
  switch (node[0]) {
    case 1: {
      const v = ctx.values[node[1]];
      if (typeof v === "function") return "";
      if (v instanceof Date) return v.toLocaleString(ctx.locale);
      return (v ?? "") as ReactNode;
    }
    case 2:
      return formatNumber(ctx.locale, toNumber(ctx.values[node[1]]));
    case 3:
      return formatDate(ctx.locale, ctx.values[node[1]], dateOptions(node[2], DATE_STYLES), `d${node[2]}`);
    case 4:
      return formatDate(ctx.locale, ctx.values[node[1]], dateOptions(node[2], TIME_STYLES), `t${node[2]}`);
    case 5:
      return renderList(selectBranch(node, ctx.values), ctx);
    case 6: {
      const outer = ctx.pound;
      ctx.pound = toNumber(ctx.values[node[1]]) - node[3];
      const out = renderList(pluralBranch(ctx.locale, node, ctx.values), ctx);
      ctx.pound = outer;
      return out;
    }
    case 7:
      return ctx.pound == null ? "#" : formatNumber(ctx.locale, ctx.pound);
    case 8:
      return renderTag(node, ctx);
  }
}

function plainText(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(plainText).join("");
  return "";
}

function renderTag(node: [8, string, MessageNode[], MessageNode[]?], ctx: Ctx): ReactNode {
  const children = renderList(node[2], ctx);
  if (!ctx.rich) return children;
  const key = `t${ctx.keySeq++}`;
  const extra = node[3] != null ? plainText(renderList(node[3], ctx)) : undefined;
  const handler = ctx.values[node[1]];
  if (Object.hasOwn(ctx.values, node[1]) && typeof handler === "function") return handler(children, key, extra);
  switch (node[1]) {
    case "$b":
      return createElement("strong", { key }, children);
    case "$i":
      return createElement("em", { key }, children);
    case "$del":
      return createElement("del", { key }, children);
    case "$p":
      return createElement("p", { key }, children);
    case "$code":
      return createElement("code", { key }, children);
    case "$link":
      if (!extra || !/^https?:\/\//i.test(extra)) return createElement(Fragment, { key }, children);
      return createElement("a", { key, href: extra, target: "_blank", rel: "noreferrer noopener" }, children);
    default:
      return createElement(Fragment, { key }, children);
  }
}

function renderList(nodes: MessageNode[], ctx: Ctx): ReactNode {
  const out = nodes.map((n) => renderNode(n, ctx));
  if (!ctx.rich || out.every((x) => typeof x === "string" || typeof x === "number")) return out.join("");
  return out.map((x, i) => (typeof x === "object" && x != null ? x : createElement(Fragment, { key: `s${i}` }, x)));
}

export function formatToString(ast: MessageAST, values: FormatValues, locale: string): string {
  return plainText(renderList(ast, { locale, values, pound: null, rich: false, keySeq: 0 }));
}

export function formatToReact(ast: MessageAST, values: FormatValues, locale: string): ReactNode {
  return renderList(ast, { locale, values, pound: null, rich: true, keySeq: 0 });
}
