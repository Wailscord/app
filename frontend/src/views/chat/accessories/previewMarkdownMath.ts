import katex from "katex";
import "katex/dist/katex.min.css";

function disabledMacro(): never {
  throw new katex.ParseError("Disabled command");
}

const disabledMacros = Object.fromEntries([
  "def", "gdef", "edef", "xdef", "global", "long", "let", "futurelet", "newcommand", "renewcommand", "providecommand",
  "show", "message", "errmessage", "href", "url", "includegraphics", "htmlClass", "htmlId", "htmlStyle", "htmlData",
].map((name) => [`\\${name}`, disabledMacro]));

const mathTags: Record<string, true> = {
  span: true, svg: true, path: true, line: true, math: true, annotation: true, semantics: true,
  mtext: true, mn: true, mo: true, mi: true, mspace: true, mover: true, munder: true, munderover: true,
  msup: true, msub: true, msubsup: true, mfrac: true, mroot: true, msqrt: true, mtable: true, mtr: true, mtd: true,
  mlabeledtr: true, mrow: true, menclose: true, mstyle: true, mpadded: true, mphantom: true,
};

function outputSize(html: string, limit: number) {
  let count = 0;
  let depth = 0;
  for (let i = html.indexOf("<"); i !== -1; i = html.indexOf("<", i + 1)) {
    if (html[i + 1] === "/") {
      depth--;
      continue;
    }
    if (++count > limit || depth >= 256) return;
    const end = html.indexOf(">", i);
    if (end < 0) return;
    const tag = html.slice(i + 1, end);
    if (!Object.hasOwn(mathTags, tag.split(/[\s/]/, 1)[0]) || /\s(?:on\w+|(?:xlink:)?href|src)\s*=|url\s*\(/i.test(tag)) return;
    if (!tag.endsWith("/")) depth++;
  }
  if (depth === 0) return count;
}

export class PreviewMath {
  private expressions = 128;
  private characters = 16_384;
  private elements = 50_000;
  private milliseconds = 250;

  render(source: string, displayMode: boolean) {
    if (source.length > 2048 || source.length > this.characters || !this.expressions || !this.elements || this.milliseconds <= 0) return;
    this.expressions--;
    this.characters -= source.length;
    let depth = 0;
    for (const char of source) {
      if (char === "{" && ++depth > 64) return;
      if (char === "}" && depth > 0) depth--;
    }
    const start = performance.now();
    try {
      const html = katex.renderToString(source, {
        displayMode, output: "htmlAndMathml", trust: false, strict: "error", throwOnError: true,
        maxSize: 20, maxExpand: 1000, macros: { ...disabledMacros },
      });
      const size = outputSize(html, Math.min(10_000, this.elements));
      if (size == null) return;
      this.elements -= size;
      return html;
    } catch {
      return;
    } finally {
      this.milliseconds -= performance.now() - start;
    }
  }
}
