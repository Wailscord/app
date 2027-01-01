import { useEffect, useId, useRef, useState } from "react";
import { Button, Checkbox, Heading, SearchBar, Text, TextButton } from "@/components/common";
import type { Channel } from "@/discord/types";
import { t, tx } from "@/i18n";
import { ArrowSmallLeftIcon } from "@/icons";
import type { WebFeature } from "@/stores/actions/webPresence";
import { channelTypeIcon } from "@/views/guilds/ChannelIcon";
import { helpLink } from "@/views/settings/DataUsage";
import { featureText, useKnownChannels, webPagesArticle } from "./features";
import type { WebContentEditor } from "./useWebContent";
import "./webPresence.css";

interface Props {
  feature: WebFeature;
  editor: WebContentEditor;
  disabled: boolean;
}

function Breadcrumb({ title, back }: { title: string; back(): void }) {
  return <div className="webCrumbs">
    <Button size="small" variant="icon-only" icon={ArrowSmallLeftIcon} aria-label={t("13/7kX")} onClick={back} />
    <nav aria-label={t("bM+M/m")}><ol>
      <li><button type="button" className="webCrumbLink wc-focus-ring" onClick={back}><Text tag="span" variant="body-md/normal" color="none" lineClamp={1}>{t("tdhddn")}</Text></button>
        <Text tag="span" variant="body-md/normal" color="interactive-text-default" aria-hidden>/</Text></li>
      <li aria-current="page"><Text variant="body-md/medium">{title}</Text></li>
    </ol></nav>
  </div>;
}

function ChannelRow({ channel, checked, disabled, toggle }: { channel: Channel; checked: boolean; disabled: boolean; toggle(): void }) {
  const Icon = channelTypeIcon(channel);
  return <button type="button" role="checkbox" aria-checked={checked} disabled={disabled} className="webChannelRow wc-focus-ring" onClick={toggle}>
    <Icon size="xs" color="var(--icon-subtle)" aria-hidden />
    <Text tag="span" variant="body-md/medium" lineClamp={1}>{channel.name}</Text>
    <Checkbox displayOnly checked={checked} disabled={disabled} />
  </button>;
}

function ChannelPicker({ feature, editor, disabled }: Props) {
  const id = useId();
  const [query, setQuery] = useState("");
  const { content, draft } = editor;
  const channels = useKnownChannels(content?.[feature].channels.filter(({ eligible }) => eligible).map(({ channel_id }) => channel_id) ?? []);
  if (!draft) return null;
  const { included } = draft[feature];
  const count = channels.filter((channel) => included.has(channel.id)).length, all = count === channels.length;
  const search = query.trim().toLocaleLowerCase(), found = channels.filter(({ name }) => name?.toLocaleLowerCase().includes(search));
  const select = (rows: Channel[], on: boolean) => {
    const next = new Set(included);
    for (const row of rows) if (on) next.add(row.id); else next.delete(row.id);
    editor.change(feature, { included: next });
  };
  return <div className="webChannels">
    <div className="webChannelsHead">
      <Text id={id} variant="body-md/medium">{t(featureText[feature].channels)}</Text>
      {channels.length > 0 && <div>
        <Text tag="span" variant="body-sm/normal" color="text-subtle" aria-live="polite" aria-atomic>{t("KaAdWl", { count })}</Text>
        <Text tag="span" variant="body-sm/normal" color="text-subtle" aria-hidden>•</Text>
        <TextButton textVariant="body-sm/semibold" disabled={disabled} aria-describedby={id} onClick={() => select(channels, !all)}>{t(all ? "MECJZo" : "l4rqaz")}</TextButton>
      </div>}
    </div>
    {channels.length > 0 && <div className="webChannelsFound">
      <SearchBar size="md" query={query} onChange={setQuery} onClear={() => setQuery("")} placeholder={t("wM7uRI")} aria-label={t("wM7uRI")} />
      {found.length > 0 && <div role="group" aria-labelledby={id} className="webChannelList">
        {found.map((channel) => <ChannelRow key={channel.id} channel={channel} checked={included.has(channel.id)} disabled={disabled}
          toggle={() => select([channel], !included.has(channel.id))} />)}
      </div>}
      <div aria-live="polite">{!found.length && <Text variant="body-sm/normal" color="text-muted">{t("f5cMAg")}</Text>}</div>
    </div>}
  </div>;
}

export function WebPresenceChannels({ feature, editor, disabled }: Props) {
  const heading = useRef<HTMLDivElement>(null);
  const { title, description } = featureText[feature];
  useEffect(() => { heading.current?.focus(); }, [feature]);
  return <div className="webFeaturePage">
    <Breadcrumb title={t(title)} back={() => editor.show()} />
    <div className="webFeatureBody">
      <div className="webFeatureIntro">
        <div ref={heading} tabIndex={-1}><Heading variant="heading-lg/medium">{t(title)}</Heading></div>
        <Text variant="body-sm/normal" color="text-subtle">{tx(description, { learnMoreURL: webPagesArticle, $link: helpLink })}</Text>
      </div>
      <ChannelPicker key={feature} {...{ feature, editor, disabled }} />
    </div>
  </div>;
}
