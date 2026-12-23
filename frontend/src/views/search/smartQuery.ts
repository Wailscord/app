import type { SmartQuery } from "@/stores/smartSearch";
import { MAX_QUERY } from "@/stores/searchHistory";
import { searchResolver } from "./resolver";
import { queryFromTokens, tokenize, type SearchQueryValues, type Token } from "./tokenizer";

export interface SearchQuestion extends SmartQuery { prefix: string }

export function searchQuestion(guildId: string, query: string, tokens: Token[], filters: SearchQueryValues): SearchQuestion | undefined {
  const parts: string[] = [];
  let prefix = "";
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.type === "NON_TOKEN") parts.push(token.full());
    else if (token.type === "FILTER_IN" && tokens[i + 1]?.type === "ANSWER_IN") {
      prefix += query.slice(token.start, tokens[++i].end) + " ";
    } else return;
  }
  const text = parts.join(" ").trim();
  if (!text || query.length > MAX_QUERY) return;
  const channelIds = filters.channel_id as string[] | undefined;
  if (prefix && !channelIds?.length) return;
  return { guildId, channelIds: channelIds ?? [], text, prefix, key: `${channelIds?.join("|") ?? ""}:${query}` };
}

export function followUp(question: SearchQuestion, suggestion: string) {
  const query = question.prefix + suggestion;
  if (query.length > MAX_QUERY) return;
  const tokens = tokenize(query, searchResolver(question.guildId));
  const parsed = searchQuestion(question.guildId, query, tokens, queryFromTokens(tokens));
  if (parsed?.text !== suggestion || parsed.prefix !== question.prefix || parsed.channelIds.length !== question.channelIds.length ||
    !parsed.channelIds.every((id) => question.channelIds.includes(id))) return;
  return query;
}
