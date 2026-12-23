import { useMemo, useState, type ReactNode } from "react";
import { Heading, Text, cx } from "@/components/common";
import { Markdown, parserFor, RULES, type MarkdownProps } from "@/markdown";
import { destination } from "@/markdown/links";
import { proxied } from "@/platform/native";
import { gifAutoPlay, useUserSetting } from "@/stores/userSettings";
import { discordMediaURL } from "@/utils/externalURL";
import { closeSettings, openSettings } from "./store";
import "./changelog.css";

const parse = parserFor({
  escape: RULES.escape, strong: RULES.strong, em: RULES.em, u: RULES.u, s: RULES.s, br: RULES.br,
  inlineCode: RULES.inlineCode, blockQuote: RULES.blockQuote, list: RULES.list, text: RULES.text,
  link: {
    ...RULES.link,
    parse(capture, nested, state) {
      if (/^\/activities\/\d+\/?(?:[?#]|$)/.test(capture[3])) capture[3] = `https://discord.com${capture[3]}`;
      if (!/^https?:\/\//i.test(capture[3])) return { type: "text", content: capture[1] };
      return RULES.link.parse(capture, nested, state);
    },
  },
});

const colors = {
  added: "text-feedback-positive", fixed: "text-feedback-critical", improved: "text-brand", progress: "text-feedback-warning",
};

function InlineImage({ src, alt, size }: { src: string; alt: string; size?: string }) {
  const autoPlay = useUserSetting(gifAutoPlay);
  const [active, setActive] = useState(false);
  const [failed, setFailed] = useState(false);
  const url = URL.parse(discordMediaURL(src) ?? "");
  if (failed || !url || !["cdn.discordapp.com", "media.discordapp.net"].includes(url.hostname) ||
    !/^\/attachments\/\d+\/\d+\/[^/]+$/.test(url.pathname)) return null;
  const interactive = !autoPlay && /\.gif$/i.test(url.pathname);
  const still = interactive && !active;
  if (still) {
    url.host = "media.discordapp.net";
    url.searchParams.set("format", "webp");
  }
  const dimensions = size && /^([1-9]\d{0,4})x([1-9]\d{0,4})$/.exec(size.trim());
  let width, height;
  if (dimensions) {
    const w = Number(dimensions[1]), h = Number(dimensions[2]);
    const scale = Math.min(1, 432 / w, 400 / h);
    width = Math.max(1, Math.round(w * scale));
    height = Math.max(1, Math.round(h * scale));
  }
  return <div className="changelogInlineImage">
    <img alt={alt} loading="lazy" src={proxied(url.href)} width={width} height={height} onError={() => setFailed(true)}
      tabIndex={interactive ? 0 : undefined} onFocus={() => setActive(true)} onBlur={() => setActive(false)}
      onMouseEnter={() => setActive(true)} onMouseLeave={() => setActive(false)} />
    {still && <span>GIF</span>}
  </div>;
}

function releaseCopy(body: string, onLinkClick: MarkdownProps["onLinkClick"]) {
  const blocks: ReactNode[] = [];
  const markup = (text: string) => <Markdown nodes={parse(text, { inline: true, allowLinks: true, allowList: true })} onLinkClick={onLinkClick} />;
  function paragraph(text: string) {
    if (text.trim()) blocks.push(<Text key={blocks.length} className="changelogParagraph">{markup(text.trim())}</Text>);
  }
  for (const raw of body.replaceAll(/\r\n?/g, "\n").split(/\n\s*\n/)) {
    const block = raw.trim();
    const heading = /^([^\n]+)\n(=+|-+)$/.exec(block);
    if (heading) {
      const flags = /\{([^{}]+)\}/.exec(heading[1]);
      const names = flags?.[1].split(/\s+/) ?? [];
      const tone = names.find((name): name is keyof typeof colors => Object.hasOwn(colors, name));
      const title = flags ? heading[1].replace(flags[0], "").trim() : heading[1];
      blocks.push(<Heading key={blocks.length} level={heading[2][0] === "=" ? 2 : 3} variant="heading-sm/semibold"
        color={tone && colors[tone]} className={cx("changelogTitle", tone && "ruled", names.includes("marginTop") && "spaced")}>{markup(title)}</Heading>);
      continue;
    }
    const plainHeading = /^(#{1,3})\s+([^\n]+)$/.exec(block);
    if (plainHeading) {
      blocks.push(<Heading key={blocks.length} variant="heading-sm/semibold">{markup(plainHeading[2])}</Heading>);
      continue;
    }
    let offset = 0;
    const nested = /^(?:>|(?:[*-]|\d+\.) )/.test(block);
    for (const match of block.matchAll(/`+[^`\n]*`+|(?<!\\)!\[([^\]\n]*)\]\(\s*([^\s)]+)(?:\s+["']([^"'\n]*)["'])?\s*\)/g)) {
      if (match[1] === undefined) continue;
      paragraph(block.slice(offset, match.index));
      if (!nested) blocks.push(<InlineImage key={blocks.length} alt={match[1]} src={match[2]} size={match[3]} />);
      offset = match.index + match[0].length;
    }
    paragraph(block.slice(offset));
  }
  return blocks;
}

export function ChangelogCopy({ body, close }: { body: string; close?(): void }) {
  return useMemo(() => releaseCopy(body, (url, _, event) => {
    if (/^https:\/\/discord(?:app)?\.com\/nitro(?:[/?#]|$)/.test(url)) {
      event.preventDefault();
      close?.();
      openSettings("nitro");
    } else if (destination(url)?.kind === "activity") {
      close?.();
      closeSettings();
    }
  }), [body, close]);
}
