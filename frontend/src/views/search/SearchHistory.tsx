import { Avatar, Clickable, Text, Tooltip } from "@/components/common";
import { TextIcon, TrashIcon } from "@/icons";
import { t, type MessageKey } from "@/i18n";
import { getUser } from "@/stores";
import { clearSearchHistory, rememberSearch, useSearchHistoryStore } from "@/stores/searchHistory";
import { userAvatarURL } from "@/utils";
import { containsInvite, hideInstantInvites, hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import type { Scope } from "./filters";
import { conversationName, localDMQuery, searchableChannels, searchResolver } from "./resolver";
import { tokenize, type Token } from "./tokenizer";

export function recordQuery(id: string, query: string) {
  const mode = useStreamerMode.getState();
  if (hidePersonalInformation(mode) || (hideInstantInvites(mode) && containsInvite(query))) return;
  rememberSearch(id, query);
}

export function historyOptions(id: string, scope: Scope) {
  const mode = useStreamerMode.getState();
  const saved = useSearchHistoryStore.getState().history.get(id);
  if (!saved || hidePersonalInformation(mode)) return [];
  const resolver = searchResolver(scope === "guild" ? id : undefined);
  const items: { value: string; label: string; tokens: Token[] }[] = [];
  for (const query of saved) {
    if (hideInstantInvites(mode) && containsInvite(query)) continue;
    const { tokens, value } = scope === "dm" ? localDMQuery(query, resolver) : { tokens: tokenize(query, resolver), value: query };
    if (value && !items.some((item) => item.value === value)) items.push({ value, label: value, tokens });
  }
  return items;
}

export function SearchHeading({ title }: { title: MessageKey }) {
  return <div className="searchOptionHeading"><Text variant="body-xs/semibold" color="text-subtle">{t(title)}</Text></div>;
}

export function HistoryHeading({ id, reset }: { id: string; reset: () => void }) {
  return <div className="searchOptionHeading">
    <Text variant="body-xs/semibold" color="text-subtle">{t("tSZd5c")}</Text>
    <Tooltip text={t("dwAvX1")} position="left">
      <Clickable className="searchClearHistory" onClick={() => { clearSearchHistory(id); reset(); }}><TrashIcon size="sm" /></Clickable>
    </Tooltip>
  </div>;
}

function HistoryAnswer({ token, guildId }: { token: Token; guildId?: string }) {
  if (token.type === "ANSWER_IN") {
    const id = (token.data.get("channelIds") as string[])[0];
    const channel = searchableChannels(guildId).find((c) => c.id === id);
    if (channel) return <><TextIcon size="xs" />{conversationName(channel)}</>;
  } else if (token.type === "ANSWER_USERNAME_FROM" || token.type === "ANSWER_USERNAME_MENTIONS") {
    const user = getUser(token.data.get("userId") as string);
    if (user) return <><Avatar src={userAvatarURL(user, false, 16)} size={16} />{user.username}</>;
  }
  return token.full().trim();
}

export function HistoryLabel({ tokens, guildId }: { tokens: Token[]; guildId?: string }) {
  return <span className="searchHistoryLabel">{tokens.map((token, i) => {
    if (token.type.startsWith("ANSWER_")) return <span key={token.start} className="searchHistoryAnswer">
      <HistoryAnswer token={token} guildId={guildId} />
    </span>;
    if (tokens[i + 1]?.type.startsWith("ANSWER_")) return <span key={token.start} className="searchHistoryFilter">{token.full()}</span>;
    return token.full();
  })}</span>;
}
