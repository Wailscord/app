import type { ReactNode } from "react";
import { create } from "zustand";
import raw from "./messages/en-US.json?raw";
import { formatToReact, formatToString, type FormatValues, type MessageAST } from "./format";
import type { MessageKey } from "./keys";

export type { MessageKey } from "./keys";
export type { FormatValues, TagHandler, MessageAST } from "./format";
export { S } from "./strings";

type Messages = Record<string, MessageAST>;
const english: Messages = JSON.parse(raw);
const packs = import.meta.glob<string>(["./messages/*.json", "!./messages/en-US.json"], { query: "?raw", import: "default" });
const useDictionary = create(() => ({ locale: "en-US", messages: english }));
let revision = 0;

function supportedLocale(code: string): string {
  if (code === "en-US" || Object.hasOwn(packs, `./messages/${code}.json`)) return code;
  const [language, script] = code.split("-");
  if (Object.hasOwn(packs, `./messages/${language}.json`)) return language;
  switch (language) {
    case "nb": case "nn": return script ? "en-US" : "no";
    case "es": return script ? "es-419" : "es-ES";
    case "pt": return "pt-BR";
    case "sv": return "sv-SE";
    case "zh": return script === "Hant" ? "zh-TW" : "zh-CN";
    default: return "en-US";
  }
}

export async function setLocale(code: string): Promise<void> {
  const request = ++revision;
  const next = supportedLocale(code);
  if (next === getLocale()) return;
  if (next === "en-US") {
    useDictionary.setState(useDictionary.getInitialState());
    return;
  }
  try {
    const source = await packs[`./messages/${next}.json`]();
    if (request === revision) useDictionary.setState({ locale: next, messages: JSON.parse(source) });
  } catch (error) {
    if (request !== revision) return;
    console.error(`[i18n] Could not load ${next}`, error);
    useDictionary.setState(useDictionary.getInitialState());
  }
}

export function getLocale(): string {
  return useDictionary.getState().locale;
}

export const useLocale = () => useDictionary((s) => s.locale);

export function subscribeLocale(listener: () => void) {
  return useDictionary.subscribe(listener);
}

export function hasMessage(key: string): key is MessageKey {
  return Object.hasOwn(english, key);
}

export function t(key: MessageKey, values: FormatValues = {}): string {
  const { messages, locale } = useDictionary.getState();
  const ast = messages[key] ?? english[key];
  return ast == null ? key : formatToString(ast, values, locale);
}

export function tx(key: MessageKey, values: FormatValues = {}): ReactNode {
  const { messages, locale } = useDictionary.getState();
  const ast = messages[key] ?? english[key];
  return ast == null ? key : formatToReact(ast, values, locale);
}
