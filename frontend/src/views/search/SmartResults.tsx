import { useSyncExternalStore, type ReactNode } from "react";
import { Heading, Text, cx } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { MagnifyingGlassIcon } from "@/icons";
import { MAX_QUERY } from "@/stores/searchHistory";
import { canCite, canSmartSearch, smartChannel, useSmartAccess } from "@/stores/smartSearch";
import { useSearchAnswer } from "@/stores/searchAnswers";
import { useSuggestedSearches } from "@/stores/suggestedSearches";
import { assetURL } from "@/utils/cdn";
import { getEffectiveTheme, subscribeAppearance } from "@/views/settings/prefs";
import { containsInvite, hideInstantInvites, hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { useUIState } from "@/views/uiState";
import type { Message } from "@/discord/types";
import { SearchAnswerCard } from "./SearchAnswerCard";
import { recordQuery } from "./SearchHistory";
import { followUp, type SearchQuestion } from "./smartQuery";
import "./smartSearch.css";

function NoMatches({ failed }: { failed: boolean }) {
  const light = useSyncExternalStore(subscribeAppearance, getEffectiveTheme, () => "dark") === "light";
  const image = failed ? light ? "5153f8efac26047f.svg" : "c451b132a4f69f5b.svg" : light ? "1fa1021e7db304e1.svg" : "0dfcd735f1a5349c.svg";
  return <div className="smartNoMatches" role="status" aria-label={t("V6nAfF")}>
    <img alt="" width={160} height={160} src={assetURL(image)} />
    <div><Text variant="body-md/medium" tag="div">{t("HX/WYf")}</Text><Text variant="body-md/medium" tag="div">{t("0ySxbu")}</Text></div>
  </div>;
}

interface SmartProps {
  question: SearchQuestion;
  channelId: string;
  keywords: "loading" | "indexing" | "failed" | "hits" | "empty";
  current(): boolean;
  jump(message: Message, destination?: string, conversationId?: string): void;
  children: ReactNode;
}

export function SmartResults({ question, channelId, keywords, current, jump, children }: SmartProps) {
  const allowed = useSmartAccess(question, channelId);
  const hideInvites = useStreamerMode(hideInstantInvites);
  const hidden = useStreamerMode(hidePersonalInformation);
  const active = allowed && !hidden && !(hideInvites && containsInvite(question.text)) ? question : undefined;
  const answer = useSearchAnswer(active);
  const suggestions = useSuggestedSearches(active, 4);
  if (!active || !answer || keywords === "loading" || answer.status === "unqualified") return children;
  const standalone = keywords === "empty";
  const valid = () => current() && canSmartSearch(question) && smartChannel(question.guildId, channelId) &&
    !hidePersonalInformation(useStreamerMode.getState());
  if (answer.status === "ready" || answer.status === "loading") {
    const result = answer.status === "ready" ? answer : undefined;
    if (result && hideInvites && containsInvite(result.text)) return children;
    return <>
      <SearchAnswerCard answer={result} guildId={question.guildId} standalone={standalone} jump={(hit, destination) => {
        if (valid() && canCite(question, hit)) jump(hit, destination, result?.conversationIds.get(hit.id));
      }} />
      {!standalone && children}
    </>;
  }
  const items = hideInvites ? suggestions.items.filter((item) => !containsInvite(item)) : suggestions.items;
  const pending = !items.length && suggestions.loading;
  if (!items.length && (!pending || standalone)) return children;
  function choose(text: string) {
    if (!valid() || hideInstantInvites(useStreamerMode.getState()) && containsInvite(text)) return;
    const query = followUp(question, text);
    if (!query) return showToast(t(question.prefix.length + text.length > MAX_QUERY ? "zzAcsv" : "+XstB0"), { kind: "error" });
    recordQuery(question.guildId, query);
    useUIState.getState().setSidePanel(channelId, { kind: "search", scope: "guild", id: question.guildId, query, sessionId: crypto.randomUUID() });
    suggestions.advance();
  }
  return <>
    <section className={cx("smartSuggestions", !standalone && "smartWithHits")} aria-busy={pending}>
      <Heading level={3} variant="heading-sm/semibold" color="text-default">{t("bzswFC")}</Heading>
      <div className="smartQuestions">
        {pending && [0, 1, 2, 3].map((n) => <span className="smartQuestionLoading" aria-hidden key={n} />)}
        {items.map((item) => <button key={item} type="button" className="wc-focus-ring" onClick={() => choose(item)}>
          <MagnifyingGlassIcon size="sm" /><Text variant="body-md/medium" lineClamp={1}>{item}</Text>
        </button>)}
      </div>
      {standalone && <NoMatches failed={answer.status === "error"} />}
    </section>
    {!standalone && children}
  </>;
}
