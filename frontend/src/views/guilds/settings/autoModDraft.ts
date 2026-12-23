let pending: { guildId: string; keyword: string } | undefined;

export function prepareKeywordRule(guildId: string, keyword: string) {
  pending = { guildId, keyword };
}

export function takeKeywordRule(guildId: string) {
  const keyword = pending?.guildId === guildId ? pending.keyword : undefined;
  pending = undefined;
  return keyword;
}
