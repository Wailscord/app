import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button, Heading, NewBadge, Switch, Text } from "@/components/common";
import type { Channel } from "@/discord/types";
import { t, tx } from "@/i18n";
import { ChevronLargeRightIcon } from "@/icons";
import { webFeatures, type WebContent, type WebDraft, type WebFeature } from "@/stores/actions/webPresence";
import { useSummaryReview } from "@/stores/webPresence";
import { channelTypeIcon } from "@/views/guilds/ChannelIcon";
import { openModal } from "@/views/menus/shared";
import { helpLink } from "@/views/settings/DataUsage";
import { featureText, useKnownChannels, webPagesArticle } from "./features";
import { SummaryReview } from "./SummaryReview";
import type { WebContentEditor } from "./useWebContent";
import "./webPresence.css";

const maxShown = 3;

function useFitting(names: string, total: number) {
  const box = useRef<HTMLDivElement>(null);
  const [count, setCount] = useState(1);
  useLayoutEffect(() => {
    const element = box.current, sizer = element?.firstElementChild;
    if (!element || !sizer) return;
    const update = () => {
      const widths = Array.from(sizer.children, (child) => child.getBoundingClientRect().width);
      const more = widths.pop() ?? 0;
      let used = 0, next = 1;
      for (const [index, width] of widths.entries()) {
        used += width;
        if (Math.round(used + (index < total - 1 ? more : 0)) >= Math.round(element.clientWidth)) break;
        next = index + 1;
      }
      setCount(next);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [names, total]);
  return { box, count };
}

function SummaryItem({ channel, first }: { channel: Channel; first: boolean }) {
  const Icon = channelTypeIcon(channel);
  return <Text variant="body-sm/medium" color="none" className="webChannelItem">{first ? null : ", "}
    <Icon size="custom" width={14} height={14} color="currentColor" aria-hidden />{channel.name}</Text>;
}

function MoreItem({ count }: { count: number }) {
  return <Text variant="body-sm/medium" color="none" className="webChannelMore">{", "}{t("F6iMs4", { count })}</Text>;
}

function ChannelSummary({ channels }: { channels: Channel[] }) {
  const items = channels.slice(0, maxShown), total = channels.length;
  const { box, count } = useFitting(items.map(({ name }) => name).join(), total);
  if (!total) return <Text variant="body-sm/medium" color="none">{t("PoWNfe")}</Text>;
  const shown = Math.min(count, items.length);
  const row = (channel: Channel, index: number) => <SummaryItem key={channel.id} channel={channel} first={index === 0} />;
  return <div className="webChannelSummary" ref={box}>
    <div className="webChannelSizer" aria-hidden>{items.map(row)}<MoreItem count={total} /></div>
    {items.slice(0, shown).map(row)}
    {total > shown && <MoreItem count={total - shown} />}
  </div>;
}

interface RowProps {
  feature: WebFeature;
  content: WebContent;
  draft: WebDraft;
  editor: WebContentEditor;
  disabled: boolean;
}

function FeatureRow({ feature, content, draft, editor, disabled }: RowProps) {
  const row = useRef<HTMLButtonElement>(null);
  const returning = editor.returnTo === feature;
  useEffect(() => { if (returning) row.current?.focus(); }, [returning]);
  const { enabled, included } = draft[feature], { title, description } = featureText[feature];
  const channels = useKnownChannels(content[feature].channels.filter((channel) => channel.eligible && included.has(channel.channel_id)).map(({ channel_id }) => channel_id));
  return <div className="webFeature">
    <div className="webFeatureHead">
      <div className="webFeatureText" data-disabled={disabled}>
        <Text variant="body-md/medium">{t(title)}</Text>
        <Text variant="body-sm/normal" color="text-subtle">{tx(description, { learnMoreURL: webPagesArticle, $link: helpLink })}</Text>
      </div>
      <Switch aria-label={t(title)} checked={enabled} disabled={disabled} onChange={(value) => editor.change(feature, { enabled: value })} />
    </div>
    {enabled && <button ref={row} type="button" className="webSelected wc-focus-ring" onClick={() => editor.show(feature)}
      aria-label={t("7iIGZ2", { featureTitle: t(title), count: channels.length })}>
      <Text variant="body-sm/medium" color="none" className="webSelectedLabel">{t("ZS+NM3")}</Text>
      <span className="webSelectedEnd"><ChannelSummary channels={channels} /><ChevronLargeRightIcon size="refresh_sm" color="currentColor" /></span>
    </button>}
  </div>;
}

function ReviewRow({ guildId, disabled }: { guildId: string; disabled: boolean }) {
  return <section className="webReviewRow">
    <div>
      <Heading level={4} variant="heading-sm/medium">{t("Bz71mg")}</Heading>
      <Text variant="body-sm/normal" color="text-subtle">{t("49TARv")}</Text>
    </div>
    <Button variant="secondary" onClick={() => openModal((close) => <SummaryReview guildId={guildId} disabled={disabled} close={close} />)}>{t("+dSZbK")}</Button>
  </section>;
}

export function WebPresenceSection({ guildId, editor, disabled }: { guildId: string; editor: WebContentEditor; disabled: boolean }) {
  const review = useSummaryReview(guildId);
  const { enabled, content, draft } = editor;
  if (!enabled || !content || !draft) return null;
  return <><hr /><div className="webPresence">
    <div className="webPresenceIntro">
      <div><Heading level={3} variant="heading-sm/medium">{t("OLNu03")}</Heading><NewBadge /></div>
      <Text variant="body-sm/normal" color="text-subtle">{t("yTP3YK")}</Text>
    </div>
    {webFeatures.map((feature) => <FeatureRow key={feature} {...{ feature, content, draft, editor, disabled }} />)}
    {review && <ReviewRow guildId={guildId} disabled={disabled} />}
  </div></>;
}
