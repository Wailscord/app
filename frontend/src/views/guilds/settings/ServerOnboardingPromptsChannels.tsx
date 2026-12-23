import { Fragment, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Button, Checkbox, Clickable, Heading, Modal, Text, openContextMenu } from "@/components/common";
import type { Channel, Guild } from "@/discord/types";
import { t, tx } from "@/i18n";
import { CheckmarkLargeIcon, ChevronSmallDownIcon, ChevronSmallUpIcon, CircleInformationIcon, LockIcon, TextIcon } from "@/icons";
import { emojiImageURL } from "@/markdown/emojiImage";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { unlockChannels, unlockOverwrite } from "@/stores/actions/serverOnboardingPromptsAccess";
import { assigned, minimumChannels, recommendations, type PromptChannels } from "@/stores/actions/serverOnboardingPromptsChannels";
import { isVoiceChannel } from "@/stores/channel";
import { refreshed } from "@/stores/copyRefresh";
import { ChannelContextMenu } from "@/views/menus/ChannelContextMenu";
import { channelTypeIcon } from "../ChannelIcon";
import type { PromptEditorProps } from "./ServerOnboardingPrompts";

interface ReviewProps {
  guild: Guild;
  session: PrivatePanelSession;
  first: Channel;
  locked: Channel[];
  busy: boolean;
  close(): void;
}

function emphasis(children: ReactNode, key: string) {
  return <Text tag="span" key={key} variant="body-md/medium" color="text-strong">{children}</Text>;
}

function UnlockReview({ guild, session, first, locked, busy, close }: ReviewProps) {
  const [review, setReview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const active = useRef(false);
  useLayoutEffect(() => {
    active.current = !busy;
    return () => { active.current = false; };
  }, [busy]);
  const [selected, setSelected] = useState(() => new Map<string, Channel>(unlockOverwrite(guild.id, first) ? [[first.id, first]] : []));
  const eligible = locked.filter((channel) => unlockOverwrite(guild.id, channel));
  const valid = selected.size > 0 && [...selected.values()].every((channel) =>
    eligible.some((current) => current.id === channel.id) && unlockOverwrite(guild.id, channel));
  const all = valid && selected.size === eligible.length;
  const disabled = busy || saving;
  function toggle(channel: Channel) {
    const next = new Map(selected);
    if (!next.delete(channel.id)) next.set(channel.id, channel);
    setSelected(next);
  }
  async function save() {
    if (!valid || disabled || !active.current) return;
    setSaving(true);
    try {
      await unlockChannels(session, guild.id, [...selected.values()], () => active.current);
      if (active.current) close();
    } catch {
      if (active.current) {
        setSaving(false);
        setFailed(true);
        setSelected(new Map());
      }
    }
  }
  return <Modal title={t(review ? "y77PiT" : "PJOCL6")} subtitle={review ? t("ZSzBe5") : undefined} onClose={close}
    dismissable={!disabled} onClosing={() => { active.current = false; }} footer={<>
      <Button variant="secondary" disabled={disabled} onClick={close}>{t("ETE/oC")}</Button>
      {review ? <Button submitting={saving} disabled={disabled || !valid} onClick={() => void save()}>{t("PggHmu")}</Button>
        : <Button disabled={disabled} onClick={() => setReview(true)}>{t("bEnleq")}</Button>}
    </>}>
    {!review ? <div className="obPromptExplainer">
      {(["8JzOBn", "UcGDkt", "kALJ5q"] as const).map((key, index) => <div key={key}>
        <img alt="" width={24} height={24} src={emojiImageURL(["\u{1f440}", "\u{1f929}", "\u{1f4da}"][index])} />
        <Text color="text-muted">{tx(key, { emphasisHook: emphasis })}</Text>
      </div>)}
    </div> : <>
      <div className="obPromptBetween">
        <Text variant="body-sm/medium" color="text-muted">{tx("rrYCq2", { count: locked.length })}</Text>
        <Checkbox checked={all} labelType="secondary" disabled={disabled || !eligible.length && !selected.size}
          onChange={() => setSelected(all || selected.size && !valid ? new Map() : new Map(eligible.map((c) => [c.id, c])))}>{t("l4rqaz")}</Checkbox>
      </div>
      <div className="obPromptRows">{locked.map((channel) => {
        const Icon = channelTypeIcon(channel);
        const checked = selected.has(channel.id), blocked = !eligible.includes(channel);
        return <button type="button" className="obPromptRow" key={channel.id} role="checkbox" aria-checked={checked}
          disabled={disabled || blocked && !checked} title={blocked ? t("RW4lJz") : undefined} onClick={() => toggle(channel)}>
          <Icon size="xs" /><Text tag="span" variant="body-md/medium" lineClamp={1}>{channel.name}</Text>
          <Checkbox checked={checked} disabled={blocked} displayOnly />
        </button>;
      })}</div>
      <Text variant="body-xs/normal" color="text-muted">{tx("OP/pKr", { emphasisHook: (text, key) => <strong key={key}>{text}</strong>,
        brandHook: (text, key) => <Text tag="span" key={key} variant="body-xs/normal" color="text-brand">{text}</Text> })}</Text>
      {(failed || !valid && !!selected.size || !eligible.length) && <Text variant="body-sm/normal" color="text-feedback-critical" role="alert">
        {t(failed ? "iLdiqY" : "RW4lJz")}
      </Text>}
    </>}
  </Modal>;
}

interface ChannelsProps extends PromptEditorProps {
  modeControl: ReactNode;
  channels: PromptChannels;
  defaults: Set<string>;
}

function Preview({ channels, defaults, value, busy, scroll }: Pick<ChannelsProps, "channels" | "defaults" | "value" | "busy"> & { scroll(): void }) {
  const advanced = value.mode === 1;
  const prompts = advanced ? value.prompts : [];
  const { total, fromQuestions } = minimumChannels(channels, defaults, prompts);
  const chat = minimumChannels(channels, defaults, prompts, true);
  const rows: ReactNode[] = [];
  for (const { category, channels: children } of channels.groups) {
    const included = children.filter((ch) => assigned(ch, defaults) && channels.defaults.has(ch.id));
    if (!included.length && !(category && defaults.has(category.id))) continue;
    if (category) rows.push(<Text className="obPromptPreviewCategory" key={category.id} variant="body-xs/semibold" color="text-muted"
      aria-label={t("y5l3J2", { categoryName: category.name })}><ChevronSmallDownIcon size="xxs" />{category.name}</Text>);
    for (const channel of included) {
      const Icon = channelTypeIcon(channel);
      rows.push(<div className="obPromptPreviewChannel" key={channel.id}>
        <Icon size="xs" /><Text variant="body-md/normal" color="text-muted" lineClamp={1}>{channel.name}</Text>
        {channels.chattable.has(channel.id) && <span className="obPromptChattable" />}
      </div>);
    }
  }
  return <aside aria-label={t("kew925")} className="obPromptPreview">
    <div className="obPromptCounts">
      <Text tag="span" variant="body-xs/semibold" color="text-brand">{tx("kvroKO", { count: chat.total })}</Text>
      <Text tag="span" variant="body-xs/semibold" color="text-muted">{tx("0MjxJ5", { count: total })}</Text>
      {advanced && <>
        <Text className="obPromptNote" variant="body-xs/normal" color="text-muted"><CircleInformationIcon size="sm" />{t("AyvkOK")}</Text>
        <Text className="obPromptNote" variant="body-xs/normal" color="text-muted"><CircleInformationIcon size="sm" />
          <span>{tx("8Geut3", { count: fromQuestions, prejoinHook: (text, key) =>
            <button type="button" key={key} className="obPromptLink" disabled={busy} onClick={scroll}>{text}</button> })}</span>
        </Text>
      </>}
    </div>
    {rows.length ? rows : <div className="obPromptEmpty"><TextIcon size="md" /><Text color="text-muted">{t("Qj6O91")}</Text></div>}
  </aside>;
}

export default function ServerOnboardingPromptsChannels(props: ChannelsProps) {
  const { guild, channels, defaults, change, value, busy, children, modeControl, session, topReadChannelIds = [] } = props;
  const [collapsed, setCollapsed] = useState(false), [dismissed, setDismissed] = useState(false);
  const [locked, setLocked] = useState<Channel>();
  const questions = useRef<HTMLDivElement>(null);
  const popular = recommendations(guild, channels, topReadChannelIds);
  const suggested = dismissed ? [] : popular.filter((channel) => !assigned(channel, defaults));
  const Caret = collapsed ? ChevronSmallDownIcon : ChevronSmallUpIcon;
  function menu(event: MouseEvent, channel: Channel) {
    if (!busy) openContextMenu(event, (close) => <ChannelContextMenu channel={channel} onClose={close} />);
  }
  function toggle(channel: Channel) {
    if (busy) return;
    if (!defaults.has(channel.id) && !channels.defaults.has(channel.id)) return setLocked(channel);
    const next = new Set(defaults);
    if (!next.delete(channel.id)) next.add(channel.id);
    change({ ...value, default_channel_ids: [...next] });
  }
  function row(channel: Channel, recommendation = false) {
    const inherited = !!channel.parent_id && defaults.has(channel.parent_id);
    const checked = assigned(channel, defaults), allowed = channels.defaults.has(channel.id);
    const Icon = channelTypeIcon(channel, guild);
    const hint = inherited ? t("Lz94y1") : !allowed ? t("031cXt") : channel.id === guild.rules_channel_id ? t("2XWEK9")
      : isVoiceChannel(channel) ? t("t6iJLY") : undefined;
    const blocked = busy || inherited;
    const action = recommendation || !allowed && !checked;
    return <Clickable key={channel.id} className="obPromptRow" disabled={blocked} title={hint} role={action ? "button" : "checkbox"}
      aria-checked={action ? undefined : checked} onClick={() => toggle(channel)} onContextMenu={(e) => menu(e, channel)}>
      <div className="obPromptChannelInfo">
        <div><Icon size="xs" /><Text variant="body-md/medium" color={inherited ? "text-muted" : "text-default"} lineClamp={1}>{channel.name}</Text>
          {!recommendation && popular.includes(channel) && <Text variant="body-xs/medium" color="text-brand">{t("mPxmeE")}</Text>}
        </div>
        {recommendation && channel.topic && <Text variant="body-xs/normal" lineClamp={2}>{channel.topic}</Text>}
      </div>
      {action ? <Button size="small" variant={allowed ? "brand" : "secondary"} icon={allowed ? undefined : LockIcon} disabled={blocked}
        tabIndex={-1} onClick={(event) => { event.stopPropagation(); toggle(channel); }}>{t(allowed ? "OYkgVk" : "zA9d1J")}</Button>
        : <Checkbox displayOnly checked={checked} disabled={blocked} />}
    </Clickable>;
  }
  return <div className="obPromptEditor obPromptColumns">
    <div className="obPromptBrowser">
      <button className="obPromptCollapse" type="button" aria-expanded={!collapsed} aria-label={t(refreshed("4GSygh", "WaVCGy"))}
        disabled={busy} onClick={() => setCollapsed(!collapsed)}><Caret size="xs" /></button>
      <Heading variant="heading-lg/semibold">{t("4GSygh")}</Heading>
      <Text variant="body-sm/normal">{t("Kq7FAS")}</Text>
      <Text variant="body-sm/medium" className="obPromptLinks">{modeControl}</Text>
      {!collapsed && <>
        {!!suggested.length && <>
          <Text variant="body-md/medium" color="text-strong">{t("NN7rD3")}</Text>
          <div className="obPromptBetween">
            <Text variant="body-xs/normal" color="text-muted">{t("3Uuql+")}</Text>
            <button className="obPromptDismiss" type="button" disabled={busy} onClick={() => setDismissed(true)}>
              <CheckmarkLargeIcon size="xxs" /><Text variant="body-xs/medium" tag="span" color="text-brand">{t("ZC3PJ2")}</Text>
            </button>
          </div>
          <div className="obPromptRows">{suggested.map((ch) => row(ch, true))}</div><hr />
        </>}
        {channels.groups.map(({ category, channels: group }) => !group.length ? null : <Fragment key={category?.id ?? group[0].id}>
          {category ? <button className="obPromptCategory" type="button" role="checkbox" aria-checked={defaults.has(category.id)} disabled={busy}
            onClick={() => toggle(category)} onContextMenu={(e) => menu(e, category)}>
            <Text tag="span" variant="body-sm/medium" color="text-muted" lineClamp={1}>{category.name}</Text>
            <Checkbox displayOnly checked={defaults.has(category.id)} />
          </button> : <Text className="obPromptLoose" variant="body-sm/medium" color="text-muted">{t("GSfOoo")}</Text>}
          <div className="obPromptRows">{group.map((ch) => row(ch))}</div>
        </Fragment>)}
      </>}
      {children && <div ref={questions}><hr />
        <Heading variant="heading-lg/semibold">{t("g2RnpV")}</Heading>
        <Text variant="body-sm/normal">{t("bLDQ1Q")}</Text>{children}
      </div>}
    </div>
    <Preview channels={channels} defaults={defaults} value={value} busy={busy} scroll={() => questions.current?.scrollIntoView({ behavior: "smooth" })} />
    {locked && <UnlockReview first={locked} locked={channels.locked} guild={guild} session={session} busy={busy} close={() => setLocked(undefined)} />}
  </div>;
}
