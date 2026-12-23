import type { Message } from "@/discord/types";
import type { MarkdownNode } from "./ast";
import { parserFor, RULES } from "./parser";

const candidate = /discord\.gift\/|discord(?:app)?\.com\/gifts\/|discord\.com\/billing\/promotions|promos\.discord\.gg/i;
const gift = /^https?:\/\/(?:discord\.gift|discord(?:app)?\.com\/gifts)\/([a-z0-9-]{1,160})\/?$/i;
const promotion = /^https?:\/\/(?:discord\.com\/billing\/promotions|promos\.discord\.gg)(?:\/|\/?\?code=)([a-z0-9-]{1,160})$/i;
const bare = /(?:^|\s)((?:discord\.gift\/|discord(?:app)?\.com\/gifts\/|discord\.com\/billing\/promotions|promos\.discord\.gg)[^\s"()[\]<>]+)/gi;
const parse = parserFor(RULES);
export function giftCode(raw: string) {
  const match = gift.exec(raw) ?? promotion.exec(raw);
  if (!match) return;
  const code = match[1].replaceAll("-", "");
  if (code && code.length <= 128) return code;
}

type Source = Pick<Message, "type" | "content" | "embeds">;

export function messageGiftCodes(message: Source) {
  return messageGiftLinks(message)?.codes;
}

export function messageGiftLinks(message: Source, parsed?: MarkdownNode[]) {
  if (message.type === 41 && message.embeds?.length === 1 && message.embeds[0].type === "gift") {
    const url = message.embeds[0].url;
    const code = typeof url === "string" && giftCode(url);
    return code ? { codes: [code], spoiler: false } : undefined;
  }
  if (!candidate.test(message.content)) return;
  const gifts = new Set<string>(), promotions = new Set<string>();
  let spoiler = false;
  function add(raw: string, hidden: boolean) {
    const code = giftCode(raw);
    if (!code) return;
    if (hidden) spoiler = true;
    if (gift.test(raw)) gifts.add(code);
    else if (promotions.size < 3) promotions.add(code);
  }
  function walk(nodes: MarkdownNode[], hidden = false) {
    for (let i = 0; i < nodes.length && gifts.size < 3; i++) {
      const node = nodes[i];
      if (node.type === "link") {
        if (!node.suppressEmbed) add(node.target, hidden);
      } else if (node.type === "text") {
        let text = node.content;
        for (let next = nodes[i + 1]; next?.type === "text"; next = nodes[i + 1]) { text += next.content; i++; }
        for (const match of text.matchAll(bare)) {
          add(`https://${match[1].replace(/[.,;:!?*_~|]+$/, "")}`, hidden);
          if (gifts.size === 3) return;
        }
      } else if (node.type === "list") {
        for (const item of node.items) walk(item, hidden);
      } else if ("content" in node && Array.isArray(node.content)) walk(node.content, hidden || node.type === "spoiler");
    }
  }
  walk(parsed ?? parse(message.content, { inline: true, allowLinks: true, allowHeading: true, allowList: true }));
  for (const code of promotions) if (gifts.size < 3) gifts.add(code);
  if (gifts.size) return { codes: Array.from(gifts), spoiler };
}
