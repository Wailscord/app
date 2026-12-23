import { createElement, Fragment, useMemo, type ReactNode } from "react";
import { Anchor } from "@/components/common";

const tags = new Set(["b", "strong", "i", "em", "u", "s", "br", "p", "div", "span", "ul", "ol", "li", "sub", "sup", "h1", "h2", "h3", "h4"]);

function convert(node: Node, key: number): ReactNode {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent;
  if (!(node instanceof Element)) return null;
  const tag = node.tagName.toLowerCase(), children = Array.from(node.childNodes, convert);
  if (tag === "br") return <br key={key} />;
  if (tag === "script" || tag === "style") return null;
  const href = node.getAttribute("href");
  if (tag === "a" && href && /^https:\/\//.test(href)) return <Anchor key={key} href={href}>{children}</Anchor>;
  return tags.has(tag) ? createElement(tag, { key }, ...children) : <Fragment key={key}>{children}</Fragment>;
}

export function SurveyHTML({ html }: { html: string }) {
  return useMemo(() => Array.from(new DOMParser().parseFromString(html, "text/html").body.childNodes, convert), [html]);
}
