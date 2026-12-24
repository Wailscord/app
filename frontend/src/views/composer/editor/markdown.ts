import { parserFor, RULES, type Rule, type Rules } from "@/markdown";

export type Leaf = { type: "text"; content: string; className?: string; literal?: boolean; boundary?: "inline" | "block"; soundboard?: boolean };
const leaf = (content: string, className?: string, literal?: boolean, boundary?: Leaf["boundary"]): Leaf => ({ type: "text", content, className, literal, boundary });

function decorate(name: string): Rule["parse"] {
  return (capture, parse, state) => {
    const raw = capture[0];
    switch (name) {
      case "escape": return [leaf("\\", "mdSyntax"), leaf(capture[1], undefined, true)];
      case "url": case "autolink": case "link": case "staticRouteLink": return leaf(raw, "fakeLink", true);
      case "soundboard": return { ...leaf(raw, undefined, true), soundboard: true };
      case "silentPrefix": return leaf(raw, "silentPrefix");
      case "inlineCode": {
        const tick = capture[1];
        return [leaf(tick, "mdSyntax beforeCode", true, "inline"), leaf(capture[2], "inlineCode", true), leaf(tick, "mdSyntax afterCode", true, "inline")];
      }
      case "codeBlock": {
        const lang = capture[1] ?? "";
        const out = [leaf("```", "codeBlockSyntax", true, "block")];
        if (lang) out.push(leaf(lang, "codeBlockLang", true));
        const end = raw.length >= 6 && raw.endsWith("```") ? raw.length - 3 : raw.length;
        out.push(leaf(raw.slice(3 + lang.length, end), "codeBlockText", true));
        if (end < raw.length) out.push(leaf("```", "codeBlockSyntax", true, "block"));
        return out;
      }
    }
    const style = styles[name];
    if (!style || (state._depth ?? 0) > 40) return leaf(raw);
    const content = name === "heading" || (name === "em" && capture[2] != null) ? capture[2] : capture[1];
    let start = 2;
    if (name === "heading") start = raw.indexOf(content, raw.indexOf("#") + capture[1].length);
    else if (name === "subtext") start = raw.indexOf(content, 2);
    else if (name === "em" || name === "looseEm") start = 1;
    const children = parse(content, state) as Leaf[];
    for (const child of children) child.className = child.className ? `${style} ${child.className}` : style;
    return [leaf(raw.slice(0, start), "mdSyntax"), ...children, leaf(raw.slice(start + content.length), "mdSyntax")];
  };
}

const styles: Record<string, string> = {
  strong: "bold", em: "italics", looseEm: "italics", u: "underline", s: "strikethrough", spoiler: "mdSpoiler", subtext: "mdSubtext", heading: "bold",
};
const rules: Rules = {};
for (const [name, rule] of Object.entries(RULES)) {
  if (name === "blockQuote" || name === "list" || name === "paragraph" || name === "newline") continue;
  rules[name] = { ...rule, parse: decorate(name) };
}
rules.codeBlock.match = (s, st, prev) => RULES.codeBlock.match(s, st, prev) ?? /^```(?:([a-z0-9_+.#-]+)\n)?[\s\S]*$/i.exec(s);
const parseLeaves = parserFor(rules);

export function markdownLeaves(source: string): Leaf[] {
  if (!/[`*_~|@<>[\\#]|:\/\//.test(source)) return [leaf(source)];
  return parseLeaves(source, { inline: true, allowLinks: true, allowHeading: true }) as Leaf[];
}

export function literalAt(source: string): (offset: number) => boolean {
  const leaves = markdownLeaves(source);
  let index = 0, end = leaves[0].content.length;
  return (offset) => {
    while (end <= offset) end += leaves[++index].content.length;
    return leaves[index].literal === true;
  };
}

export function codeAt(source: string, caret: number): "inline" | "block" | null {
  if (!source.includes("`")) return null;
  let mode: "inline" | "block" | null = null;
  let offset = 0;
  for (const run of markdownLeaves(source)) {
    offset += run.content.length;
    if (offset > caret) break;
    if (run.boundary) mode = mode === run.boundary ? null : run.boundary;
  }
  return mode;
}
