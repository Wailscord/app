import { stem } from "porter2";
import type { ReactNode } from "react";

const stopWords = new Set([
  "a", "an", "and", "are", "as", "at", "be", "but", "by", "for", "if", "in", "into", "is", "it", "no", "not", "of",
  "on", "or", "such", "that", "the", "their", "then", "there", "these", "they", "this", "to", "was", "will", "with",
]);

export function searchHighlighter(content: string | undefined) {
  if (!content) return;
  const terms = new Set<string>();
  for (const [token] of content.matchAll(/\w+/g)) {
    const word = token.toLowerCase();
    if (!stopWords.has(word)) terms.add(stem(word));
  }
  if (!terms.size) return;

  return (text: string) => {
    let parts: ReactNode[] | undefined;
    let start = 0;
    for (const match of text.matchAll(/\w+/g)) {
      const word = match[0].toLowerCase();
      if (stopWords.has(word) || !terms.has(stem(word))) continue;
      parts ??= [];
      if (start < match.index) parts.push(text.slice(start, match.index));
      parts.push(<span className="highlight" key={match.index}>{match[0]}</span>);
      start = match.index + word.length;
    }
    if (!parts) return text;
    if (start < text.length) parts.push(text.slice(start));
    return parts;
  };
}
