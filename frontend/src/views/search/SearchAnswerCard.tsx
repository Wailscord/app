import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Avatar, Heading, Text, Tooltip, cx } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import type { Message } from "@/discord/types";
import { t } from "@/i18n";
import { ChevronSmallDownIcon, ChevronSmallUpIcon } from "@/icons";
import type { SearchAnswer } from "@/stores/searchAnswers";
import { displayAvatarURL } from "@/utils/cdn";
import { PrivateMessageHistory } from "@/views/chat/message/privateHistory";
import { SearchResultList } from "./SearchResultList";

const progress = ["ffCCEe", "Sb2fo2", "rXNe0Z", "22g6Ju", "IogGZY", "UEnMJF", "kk7BVL", "UVa49v"] as const;

function LoadingAnswer() {
  const reduced = useReducedMotion();
  const [index, setIndex] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setIndex((n) => (n + 1) % progress.length), reduced ? 4800 : 2400);
    return () => clearInterval(timer);
  }, [reduced]);
  return <div role="status" aria-label={t("ffCCEe")}>
    <div aria-hidden className="smartAnswerLoading">
      <Text variant="body-sm/semibold" color="text-subtle">{t(progress[index])}</Text>
      {[144, 176, 120, 160].map((width) => <div key={width}><span style={{ width }} /><span /></div>)}
    </div>
  </div>;
}

function Authors({ messages, guildId }: { messages: Message[]; guildId: string }) {
  const unique = new Set<string>();
  const shown: Message[] = [];
  for (const message of messages) {
    if (unique.has(message.author.id)) continue;
    unique.add(message.author.id);
    if (shown.length < 3) shown.push(message);
  }
  const [first, second, third] = shown.map((m) => m.author.username);
  const count = unique.size - 3;
  const label = count > 0 ? "xpU76u" : third ? "/KSOKY" : second ? "i0K/dw" : "8s9z8P";
  return <div className="smartAuthors" role="img" aria-label={t(label, { first, second, third, count })}>
    {shown.map(({ author, member }) => <Avatar key={author.id} size={20} src={displayAvatarURL(author, member, guildId, false, 20)} />)}
    {count > 0 && <span aria-hidden className="body-md/semibold">+{count}</span>}
  </div>;
}

export function SearchAnswerCard({ answer, guildId, standalone, jump }: {
  answer: Extract<SearchAnswer, { status: "ready" }> | undefined;
  guildId: string;
  standalone: boolean;
  jump: (message: Message, destination?: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const expanded = standalone || open;
  useLayoutEffect(() => {
    if (!expanded && toggle.current === document.activeElement) toggle.current?.scrollIntoView({ block: "nearest" });
  }, [expanded]);
  const messages = answer && !standalone && answer.messages.length > 3 ? answer.messages.slice(0, 3) : answer?.messages;
  const label = t(expanded ? "FKLBbW" : "NuTbB9");
  const Icon = expanded ? ChevronSmallUpIcon : ChevronSmallDownIcon;
  return <section className={cx("smartAnswer", !standalone && "smartWithHits", !expanded && "smartCollapsed",
    !answer && "smartLoading")} aria-label={t("ydAwWi")}>
    <div id={id} className="smartPreview">
      {answer && messages ? <>
        <header>
          <Heading level={3} variant="heading-sm/semibold" color="text-subtle" lineClamp={1}>{t("ydAwWi")}</Heading>
          <Text variant="body-md/normal" color="text-subtle" lineClamp={1}>{t("QIdSmb")}</Text>
          <Authors messages={messages} guildId={guildId} />
        </header>
        <Text tag="div" className="smartAnswerText" variant="body-md/normal">{answer.text}</Text>
        <div inert={!expanded} className="smartCitations">
          <PrivateMessageHistory value>
            <SearchResultList hits={messages} search={{ scope: "guild", id: guildId }} total={messages.length} offset={0} jump={jump} />
          </PrivateMessageHistory>
        </div>
      </> : <LoadingAnswer />}
    </div>
    {!standalone && answer && <Tooltip text={label}>
      <button ref={toggle} type="button" className="smartDisclosure wc-focus-ring" onClick={() => setOpen(!open)}
        aria-label={label} aria-controls={id} aria-expanded={expanded}><Icon size="sm" /></button>
    </Tooltip>}
  </section>;
}
