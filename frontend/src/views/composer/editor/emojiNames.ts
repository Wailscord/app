import { literalAt } from "./markdown";
import type { EditResult } from "./ops";

const NAME = /(?<!<a?):([\p{L}\p{M}\w+-]{1,100}):(?!\d)/gu;

const inOpenCode = (text: string, offset: number) => text.includes("`") && ["`", "``"].some((end) => literalAt(text + end)(offset));

export function convertEmojiNames({ value, caret }: EditResult, from: number, resolve: (name: string) => string | undefined): EditResult | undefined {
  const end = caret;
  if (value.indexOf(":") === value.lastIndexOf(":")) return;
  const literal = literalAt(value);
  let converted = "", at = 0;
  NAME.lastIndex = 0;
  for (let match = NAME.exec(value); match && match.index < end; match = NAME.exec(value)) {
    const after = match.index + match[0].length;
    const before = match.index > at ? value[match.index - 1] : "";
    const emoji = after > from && !/[\d:]/.test(before) && !literal(match.index) && !inOpenCode(value.slice(0, after), match.index) ? resolve(match[1]) : undefined;
    if (!emoji) {
      NAME.lastIndex = after - 1;
      continue;
    }
    converted += value.slice(at, match.index) + emoji;
    caret += emoji.length - Math.min(match[0].length, end - match.index);
    at = after;
  }
  return at ? { value: converted + value.slice(at), caret } : undefined;
}
