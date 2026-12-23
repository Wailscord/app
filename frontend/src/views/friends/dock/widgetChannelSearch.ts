import { fuzzy } from "@/utils/fuzzy";

function similarity(term: string, value: string) {
  if (term === value) return 1;
  const radius = Math.max(0, Math.floor(Math.max(term.length, value.length) / 2) - 1);
  const used = new Uint8Array(value.length);
  let matched = "";
  for (let i = 0; i < term.length; i++) {
    const end = Math.min(value.length, i + radius + 1);
    for (let j = Math.max(0, i - radius); j < end; j++) {
      if (!used[j] && term[i] === value[j]) {
        matched += term[i];
        used[j] = 1;
        break;
      }
    }
  }
  const count = matched.length;
  if (!count) return 0;
  let differences = 0, index = 0;
  for (let i = 0; i < value.length; i++) {
    if (used[i] && value[i] !== matched[index++]) differences++;
  }
  const score = (count / term.length + count / value.length + 1 - Math.floor(differences / 2) / count) / 3;
  if (score < .7) return score;
  let prefix = 0;
  while (prefix < 4 && term[prefix] === value[prefix]) prefix++;
  return score + prefix * .1 * (1 - score);
}

const normalized = (name: string) => name.normalize("NFD").replaceAll(/\p{M}/gu, "").toLocaleLowerCase();

export function searchChannels(query: string, fields: readonly string[][], mode: "literal" | "voice" | "regex") {
  const terms = query.split(",").map(term => term.trim()).filter(Boolean);
  const hits = new Map<number, number>();
  for (const term of terms) {
    const folded = normalized(term);
    const lower = term.toLowerCase();
    let regex: RegExp | undefined;
    if (mode === "regex") {
      try { regex = new RegExp(term, "i"); }
      catch (error) { if (!(error instanceof SyntaxError)) throw error; }
    }
    for (let i = 0; i < fields.length; i++) {
      if (hits.has(i)) continue;
      const match = fields[i].some(alias => mode === "voice" ? fuzzy(folded, normalized(alias))
        : regex ? regex.test(alias) : alias.toLowerCase().includes(lower));
      if (!match) continue;
      let best = 0;
      for (const value of fields[i]) {
        const candidate = value.toLowerCase();
        for (const part of terms) best = Math.max(best, similarity(part.toLowerCase(), candidate));
      }
      hits.set(i, best);
    }
  }
  return [...hits.keys()].sort((a, b) => (hits.get(b) ?? 0) - (hits.get(a) ?? 0));
}
