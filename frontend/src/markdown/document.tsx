import type { MarkdownIt, Token } from "markdown-it";
import { createElement, Fragment, type CSSProperties, type ReactNode } from "react";
import { inviteReference } from "@/discord/inviteLinks";
import { containsInvite, redactInvites } from "@/views/settings/streamerMode";
import { Code } from "./Code";
import { codeLanguage } from "./codeLanguages";
import { contentLink } from "./links";

type DocumentPolicy =
  | { kind: "file"; math: (source: string, inline: boolean, display: boolean) => ReactNode }
  | { kind: "directory"; hideInvites: boolean; image: (key: number, src: string, alt: string, title: string) => ReactNode };

const tags: Record<string, true> = {
  h1: true, h2: true, h3: true, h4: true, h5: true, h6: true, p: true, ul: true, li: true,
  em: true, strong: true, s: true, table: true, thead: true, tbody: true, tr: true,
};

function element(token: Token, key: number, children: ReactNode[], directory: boolean) {
  if (token.hidden) return children;
  const { tag } = token;
  if (directory) {
    if (token.type === "heading_open") return createElement(`h${Math.min(4, Number(tag[1]) + 1)}`, { key }, children);
    if (tag === "strong" && token.markup === "__") return <u key={key}>{children}</u>;
    if (tag === "blockquote") return <blockquote key={key}>{children}</blockquote>;
  }
  if (tag === "blockquote") return <div key={key} className="blockquoteContainer">
    <div className="blockquoteDivider" /><blockquote>{children}</blockquote>
  </div>;
  if (tag === "ol") {
    const start = Number(token.attrGet("start") ?? 1);
    const digits = String(start + Math.max(0, children.length - 1)).length;
    return <ol key={key} start={start === 1 ? undefined : start} style={{ "--totalCharacters": digits } as CSSProperties}>{children}</ol>;
  }
  if (tag === "th" || tag === "td") {
    const align = String(token.attrGet("style")).replace(/^text-align:\s*/, "");
    const style: CSSProperties | undefined = align === "left" || align === "center" || align === "right" ? { textAlign: align } : undefined;
    return createElement(tag, { key, style }, children);
  }
  return createElement(Object.hasOwn(tags, tag) ? tag : "span", { key }, children);
}

interface Label { text: string; invalid: boolean }

function deceptive(text: string, parser: MarkdownIt) {
  const normalized = text.normalize("NFKC").replaceAll(/[。｡]/g, ".");
  return /[\p{Default_Ignorable_Code_Point}<>]|:\/\/|[\p{L}\p{N}-]\.[\p{L}]{2,}/u.test(normalized) || parser.linkify.test(normalized);
}

class MarkdownDocument {
  private remaining = 5000;
  private characters = 65_536;
  private destinations = 65_536;
  private highlight = 10_000;

  private readonly parser: MarkdownIt;
  private readonly policy: DocumentPolicy;

  constructor(parser: MarkdownIt, policy: DocumentPolicy) {
    this.parser = parser;
    this.policy = policy;
  }

  private take(text: string) {
    if (this.policy.kind === "directory" && this.policy.hideInvites) text = redactInvites(text);
    if (text.length > this.characters) {
      this.remaining = 0;
      text = text.slice(0, Math.max(0, this.characters - 1));
    }
    this.characters -= text.length;
    return text;
  }

  private link(token: Token, key: number, label: Label, children: ReactNode[]) {
    const image = token.type === "image";
    const auto = token.markup === "autolink" || token.markup === "linkify";
    let target = String(token.attrGet(image ? "src" : "href") ?? "");
    const title = String(token.attrGet("title") ?? "");
    this.destinations -= target.length;
    if (!this.remaining || this.destinations < 0) {
      this.remaining = 0;
      return children;
    }
    const raw = label.text.trim();
    if (this.policy.kind === "directory") {
      if (this.policy.hideInvites && (containsInvite(target) || containsInvite(title))) return children;
      if (token.markup === "linkify" && !/^https?:\/\//i.test(raw)) {
        if (!raw.startsWith("discord.gg/") || !inviteReference(raw)) return children;
        target = `https://${raw}`;
      }
      if (image && title.length <= 1024) {
        const node = this.policy.image(key, target, label.text, title);
        if (node) return node;
      }
    }
    const props = /^https?:\/\/[^/\\?#]/i.test(target) ? contentLink(target) : undefined;
    if (!props?.href || (!auto && (label.invalid || label.text.length > 1024 || title.length > 1024 ||
      (children.length > 0 && !raw) || deceptive(raw, this.parser) || deceptive(title, this.parser)))) {
      if (auto) return <span key={key}>&lt;{children}&gt;</span>;
      const suffix = title && title.length <= 1024 ? ` "${title}"` : "";
      return <span key={key}>{this.take(image ? "![" : "[")}{children}{this.take(`](${target}${suffix})`)}</span>;
    }
    const tooltip = auto ? props.href : title.trim() || (this.policy.kind === "directory" ? props.href : raw || props.href);
    const showTarget = (auto && this.policy.kind === "file") || !children.length;
    const cost = props.href.length + tooltip.length + (showTarget ? props.href.length - label.text.length : 0);
    if (cost > this.characters) {
      this.remaining = 0;
      return null;
    }
    this.characters -= cost;
    return <a key={key} {...props} title={tooltip}>{showTarget ? props.href : children}</a>;
  }

  private block(key: number, text: string, language: string) {
    if (text.length > this.highlight || !codeLanguage(language, text)) return <pre key={key}><code>{text}</code></pre>;
    this.highlight -= text.length;
    return <pre key={key}><Code text={text} language={language} /></pre>;
  }

  private read(stream: Iterator<Token>, depth: number, label?: Label): ReactNode[] {
    const nodes: ReactNode[] = [];
    while (this.remaining > 0) {
      const next = stream.next();
      if (next.done) break;
      const token = next.value;
      const key = this.remaining--;
      if (token.nesting === -1) break;
      if (token.nesting === 1) {
        if (depth >= 98) {
          this.remaining = 0;
          break;
        }
        if (token.tag === "a" && !label) {
          const caption = { text: "", invalid: false };
          const children = this.read(stream, depth + 1, caption);
          nodes.push(this.link(token, key, caption, children));
        } else {
          if (label && token.tag === "a") label.invalid = true;
          nodes.push(element(token, key, this.read(stream, depth + 1, label), this.policy.kind === "directory"));
        }
        continue;
      }
      if (token.type === "inline") {
        if (token.children) nodes.push(this.read(token.children.values(), depth, label));
        continue;
      }
      const text = this.take(token.type === "softbreak" || token.type === "hardbreak" ? " " : token.content);
      if (label) label.text += text;
      switch (token.type) {
        case "image":
          nodes.push(label ? text : this.link(token, key, { text, invalid: false }, text ? [text] : []));
          break;
        case "code_inline": nodes.push(<code key={key} className="inline">{text}</code>); break;
        case "fence": case "code_block":
          nodes.push(this.block(key, text, token.info.trim().split(/\s+/, 1)[0]));
          break;
        case "math_inline": case "math_inline_double": case "math_block": {
          if (label) label.invalid = true;
          const display = token.type === "math_block";
          const formula = this.policy.kind === "file" && text === token.content && this.policy.math(text, token.type === "math_inline", display);
          if (formula) nodes.push(<Fragment key={key}>{formula}</Fragment>);
          else nodes.push(display ? this.block(key, text, "latex") : <code key={key} className="inline">{text}</code>);
          break;
        }
        case "hardbreak": nodes.push(<br key={key} />); break;
        case "hr": nodes.push(<hr key={key} />); break;
        default: nodes.push(text);
      }
    }
    return nodes;
  }

  render(text: string) {
    const content = this.read(this.parser.parse(text, {}).values(), 0);
    if (this.remaining === 0) content.push("…");
    return content;
  }
}

export function renderDocument(parser: MarkdownIt, text: string, policy: DocumentPolicy) {
  try {
    return new MarkdownDocument(parser, policy).render(text);
  } catch {
    return <pre>{policy.kind === "directory" && policy.hideInvites ? redactInvites(text) : text}</pre>;
  }
}
