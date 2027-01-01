import { contentLink } from "@/markdown/links";

export type DescriptionHeading = "h1" | "h2" | "h3" | "h4";
interface RunStyle { bold?: boolean; italic?: boolean; underline?: boolean; heading?: DescriptionHeading; link?: string }
export interface DescriptionRun extends RunStyle { text: string }

const maxLength = 10_000;
const paragraphs = new Set(["P", "BLOCKQUOTE", "HR", "H1", "H2", "H3", "H4"]);
const lines = new Set(["DIV", "UL", "OL", "LI"]);
const hidden = new Set(["SCRIPT", "STYLE"]);
const links = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|https?:\/\/[^\s<]+[^<.,:;"'\])\s]/gi;
const writtenAddress = /(?:https?:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,})(?:[/:?#\s]|$)/i;

function webHost(url: string) {
  return URL.canParse(url) ? new URL(url).hostname.replace(/^www\./, "") : undefined;
}

function safeLink(url: string | null, text: string) {
  const href = contentLink(url).href;
  if (!url || !href || !/^(?:https?|mailto):/i.test(href)) return;
  const shown = writtenAddress.exec(text.trim())?.[1].toLowerCase().replace(/^www\./, "");
  return !shown || /\s/.test(text.trim()) || shown === webHost(href) ? href : undefined;
}

function styleFor(element: Element, style: RunStyle): RunStyle {
  switch (element.tagName) {
    case "B": case "STRONG": return { ...style, bold: true };
    case "I": case "EM": return { ...style, italic: true };
    case "U": return { ...style, underline: true };
    case "H1": return { ...style, heading: "h1" };
    case "H2": return { ...style, heading: "h2" };
    case "H3": return { ...style, heading: "h3" };
    case "H4": return { ...style, heading: "h4" };
    case "A": return { ...style, link: safeLink(element.getAttribute("href"), element.textContent ?? "") };
    default: return style;
  }
}

class RunWriter {
  readonly runs: DescriptionRun[] = [];
  private breaks = 0;
  private lineStart = true;

  text(value: string, style: RunStyle) {
    const text = this.lineStart ? value.trimStart() : value;
    if (!text) return;
    if (this.breaks && this.runs.length) this.runs.push({ text: "\n".repeat(this.breaks) });
    this.breaks = 0;
    this.lineStart = false;
    this.runs.push({ ...style, text });
  }
  block(count: number) {
    this.breaks = Math.max(this.breaks, count);
    this.lineStart = true;
  }
  line() {
    this.breaks = Math.min(2, this.breaks + 1);
    this.lineStart = true;
  }
}

function write(node: Node, style: RunStyle, writer: RunWriter) {
  if (node instanceof Text) return writeText(node.data.replace(/\n{3,}/g, "\n\n"), style, writer);
  if (!(node instanceof Element) || hidden.has(node.tagName)) return;
  if (node.tagName === "BR") return writer.line();
  const breaks = paragraphs.has(node.tagName) ? 2 : lines.has(node.tagName) ? 1 : 0;
  if (breaks) writer.block(breaks);
  if (node.tagName === "LI") {
    const list = node.parentElement;
    writer.text(list?.tagName === "OL" ? `${Array.prototype.indexOf.call(list.children, node) + 1}. ` : "\u2022 ", {});
  }
  const next = styleFor(node, style);
  for (const child of node.childNodes) write(child, next, writer);
  if (breaks) writer.block(breaks);
}

function writeText(text: string, style: RunStyle, writer: RunWriter) {
  if (style.link) return writer.text(text, style);
  let end = 0;
  for (const match of text.matchAll(links)) {
    writer.text(text.slice(end, match.index), style);
    const label = match[1] ?? match[0];
    writer.text(label, { ...style, link: safeLink(match[2] ?? match[0], label) });
    end = match.index + match[0].length;
  }
  writer.text(text.slice(end), style);
}

export function descriptionRuns(description: string): DescriptionRun[] {
  const source = description.slice(0, maxLength).replace(/\r\n?/g, "\n");
  const writer = new RunWriter();
  if (/[<&]/.test(source)) write(new DOMParser().parseFromString(source, "text/html").body, {}, writer);
  else writeText(source.trim().replace(/\n{3,}/g, "\n\n"), {}, writer);
  return writer.runs;
}
