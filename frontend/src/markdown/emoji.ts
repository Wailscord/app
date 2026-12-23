import emojisRaw from "./emoji/emojis.json?raw";

interface EmojiNames { byName: Map<string, string>; bySurrogate: Map<string, string> }
let loaded: EmojiNames | undefined;

function load(): EmojiNames {
  if (loaded) return loaded;
  const list: [string[], string][] = JSON.parse(emojisRaw);
  const byName = new Map<string, string>();
  const bySurrogate = new Map<string, string>();
  for (const [names, surrogate] of list) {
    for (const n of names) if (!byName.has(n)) byName.set(n, surrogate);
    if (!bySurrogate.has(surrogate)) bySurrogate.set(surrogate, names[0]);
  }
  return loaded = { byName, bySurrogate };
}

export function nameToSurrogate(name: string): string {
  return load().byName.get(name) ?? "";
}

export function surrogateToName(surrogate: string): string | undefined {
  return load().bySurrogate.get(surrogate);
}

const MAYBE_EMOJI =
  /[\u200d\ud800-\udfff\u0300-\u036f\ufe20-\ufe2f\u20d0-\u20ff\ufe0e\ufe0f\u270b\u2b50\u2728\u26a1\u26c5\u26c4\u2614\u2615\u26bd\u26be\u26f3\u26f5\u2693\u26fd\u26f2\u26fa\u26ea\u231a\u23f0\u231b\u23f3\u26ce\u2648-\u2653\u270a\u274c\u2b55\u26d4\u2757\u2755\u2753\u2754\u2705\u274e\u267f\u23e9-\u23ec\u2795-\u2797\u27b0\u27bf\u26aa\u26ab\u25fe\u25fd\u2b1b\u2b1c\u26a7]/;

const SPLIT =
  /\ud83c[\udffb-\udfff](?=\ud83c[\udffb-\udfff])|(?:[^\ud800-\udfff][\u0300-\u036f\ufe20-\ufe2f\u20d0-\u20ff]?|[\u0300-\u036f\ufe20-\ufe2f\u20d0-\u20ff]|(?:\ud83c[\udde6-\uddff]){2}|[\ud800-\udbff][\udc00-\udfff]|[\ud800-\udfff])[\ufe0e\ufe0f]?(?:[\u0300-\u036f\ufe20-\ufe2f\u20d0-\u20ff]|\ud83c[\udffb-\udfff])?(?:\u200d(?:[^\ud800-\udfff]|(?:\ud83c[\udde6-\uddff]){2}|[\ud800-\udbff][\udc00-\udfff])[\ufe0e\ufe0f]?(?:[\u0300-\u036f\ufe20-\ufe2f\u20d0-\u20ff]|\ud83c[\udffb-\udfff])?)*/g;

const TAG_END = String.fromCodePoint(917631);
const BLACK_FLAG = String.fromCodePoint(127988);
const TAG_LETTER = /^[\u{E0061}-\u{E007A}]$/u;

export type InlinePart = { type: "text"; text: string } | { type: "emoji"; surrogate: string; name: string };

function part(s: string): InlinePart {
  const name = surrogateToName(s);
  return name != null ? { type: "emoji", surrogate: s, name: `:${name}:` } : { type: "text", text: s };
}

export function findInlineEmojis(text: string): InlinePart[] {
  if (!MAYBE_EMOJI.test(text)) return [{ type: "text", text }];
  const out: InlinePart[] = [];
  let flag = "";
  for (let t of text.match(SPLIT) ?? []) {
    if (flag !== "") {
      if (t === TAG_END) {
        t = flag + t;
        flag = "";
      } else if (TAG_LETTER.test(t)) {
        flag += t;
        continue;
      } else {
        out.push(part(flag));
        flag = "";
      }
    } else if (t === BLACK_FLAG) {
      flag = t;
      continue;
    }
    const p = part(t);
    const last = out.at(-1);
    if (p.type === "text" && last?.type === "text") last.text += p.text;
    else out.push(p);
  }
  if (flag !== "") out.push(part(flag));
  return out;
}
