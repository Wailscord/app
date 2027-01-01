import { ControlField, Fieldset } from "./settings/fields";
import { assetURL } from "@/utils/cdn";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { Popout, Text, TextArea, TextInput, FormDivider } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import { SearchableSelect } from "@/components/common/Select";
import { ChannelType, type Channel } from "@/discord/types";
import { t, tx } from "@/i18n";
import { ReactionIcon } from "@/icons";
import { nameToSurrogate } from "@/markdown/emoji";
import { useCan, useChannel, useCurrentUser } from "@/stores";
import { channelNameInput } from "@/stores/actions/channelName";
import { channelSettingsForm, type ChannelDraft, slowmodeOptions, voiceThreadExperiment } from "@/stores/actions/channelSettings";
import { saveChannel } from "@/stores/actions/guilds";
import { canEditChannel, useAccess } from "@/stores/channelAccess";
import { refreshed } from "@/stores/copyRefresh";
import { useGuildExperimentBucket } from "@/stores/experiments";
import { Permissions } from "@/utils/permissions";
import { EmojiPicker } from "@/views/expression";
import { ToggleSetting } from "@/views/settings/ui";
import type { ChannelSettingsPanelProps } from "./ChannelSettingsPanel";
import { AppChannelPicker } from "./AppChannelPicker";
import { ChannelVisibility } from "./ChannelVisibility";
import { ThreadOptions } from "./ThreadOptions";
import { RichTextField } from "./RichTextField";
import { VoiceAppPicker } from "./VoiceAppPicker";
import { VoiceOptions } from "./VoiceOptions";
import { ForumReactionSettings } from "./ForumEmojiSettings";
import { ForumDefaults } from "./ForumDefaults";
import { ForumTagSettings } from "./ForumTagSettings";
import { SaveBar } from "./settings/SaveBar";

function duration(seconds: number) {
  if (seconds === 0) return t("Yl1D84");
  if (seconds % 3600 === 0) return t("Rea2gR", { hours: seconds / 3600 });
  if (seconds % 60 === 0) return t("TS3eJb", { minutes: seconds / 60 });
  return t("geSp4K", { seconds });
}

interface SlowmodeProps {
  title: string;
  description: string;
  value: number;
  disabled: boolean;
  onChange: (seconds: number) => void;
}
function Slowmode({ title, description, value, disabled, onChange }: SlowmodeProps) {
  return <ControlField label={title} helperText={description} disabled={disabled}>
    <SearchableSelect label={title} disabled={disabled} value={String(value)} text={duration(value)} placeholder={t("dBqQu4")}
      onChange={choice => onChange(Number(choice))} options={query => slowmodeOptions(value, query)
        .map(seconds => ({ value: String(seconds), label: duration(seconds) }))} />
  </ControlField>;
}

function ChannelArt({ category }: { category: boolean }) {
  return <div className="channelArt" aria-hidden="true">
    <img className="channelArtDark" src={assetURL(category ? "8819ff5e2c203fa4.svg" : "b00bbf36ff21d401.svg")} width={280} height={165} alt="" />
    <img className="channelArtLight" src={assetURL(category ? "74f00f2978cef9b7.svg" : "3380094bf65fc5f7.svg")} width={280} height={165} alt="" />
  </div>;
}

function inlineEmoji(value: string) {
  return value.replaceAll(/(?<!<):([a-z0-9_+-]+):(?![0-9]+>)/gi, (match, name) => nameToSurrogate(name) || match);
}

type OverviewFields = {
  channel: Channel;
  form: ReturnType<typeof channelSettingsForm>;
  change: (draft: ChannelDraft) => void;
  disabled: boolean;
};

function ChannelName({ channel, form, change, disabled }: OverviewFields) {
  const field = useRef<HTMLInputElement>(null);
  const cursor = useRef<number | null>(null);
  const label = t(form.category ? "OCAkGP" : form.post ? "uyVrTN" : form.thread ? "j3XWjD" : "PVbHDl");
  function update(value: string, position?: number) {
    const name = channelNameInput(value, channel.type);
    if (name.length > 100) return;
    const offset = position ?? field.current?.selectionStart ?? value.length;
    change({ name });
    const next = channelNameInput(value.slice(0, offset), channel.type).length;
    requestAnimationFrame(() => field.current?.setSelectionRange(next, next));
  }
  function insert(value: string) {
    const pos = cursor.current ?? form.name.length;
    const next = form.name.slice(0, pos) + value + form.name.slice(pos);
    if (next.length > 100) return;
    cursor.current = pos + value.length;
    update(next, cursor.current);
    field.current?.focus();
  }
  return <TextInput label={label} inputRef={field} value={form.name} fullWidth maxLength={100} disabled={disabled} autoFocus
    name={form.category ? "category-name" : form.post ? "post-title" : form.thread ? "thread-name" : "channel-name"}
    onChange={value => update(value)} onBlur={({ currentTarget: input }) => {
      cursor.current = input.selectionStart === 0 && input.selectionEnd === input.value.length ? input.value.length : input.selectionStart;
      if (form.thread && form.name.trim() !== form.name) change({ name: form.name.trim() });
    }} trailing={!disabled && <Popout position="bottom" align="right" animation="none" renderPopout={({ closePopout }) => (
      <EmojiPicker guildId={channel.guild_id} channelId={channel.id} onClose={closePopout} unicodeOnly
        onSelect={emoji => { if (!emoji.id) insert(emoji.name); }} />
    )}><button type="button" className="channelNameEmoji wc-focus-ring" aria-label={t("lPHwuQ")}><ReactionIcon size="sm" /></button></Popout>} />;
}

function ChannelOptions({ channel, form, change, disabled }: OverviewFields) {
  return <>
    <ChannelVisibility channel={channel} form={form} change={change} disabled={disabled} />
    {form.canConvert && <div className="channelNews">
      <ToggleSetting title={t("Au2b7m")} subtitle={tx("tI7KNX", { documentationLink: "https://support.discord.com/hc/articles/360032008192" })}
        value={form.news} disabled={disabled} onChange={news => change({ news, showSummaries: undefined, rate_limit_per_user: undefined })} />
      <InlineNotice>{t("2Ab4Id")}</InlineNotice>
    </div>}
    {form.hasSummaries && <ToggleSetting title={t("id3ozj")} subtitle={tx("feJW1z", { helpdeskArticle: "https://support.discord.com/hc/articles/12926016807575" })}
      value={form.showSummaries} disabled={disabled} onChange={showSummaries => change({ showSummaries })} />}
    {!form.thread && <ThreadOptions form={form} change={change} disabled={disabled} />}
    {form.hasMedia && <ToggleSetting title={t("u8LZOt")} subtitle={t("J4wCc7")} value={form.showMedia} disabled={disabled}
      onChange={showMedia => change({ showMedia })} />}
  </>;
}

function ChannelDelays({ form, change, disabled }: Omit<OverviewFields, "channel">) {
  if (!form.hasSlowmode || form.news) return null;
  if (!form.forum) return <Slowmode title={t("tTHx98")} description={t(form.thread ? "OMmNCv" : "HEA/DU")} disabled={disabled}
    value={form.slowmode} onChange={rate_limit_per_user => change({ rate_limit_per_user })} />;
  return <><FormDivider /><Fieldset title={t("tTHx98")}>
    <Slowmode title={t("O1c02q")} description={t("a+1pdO")} disabled={disabled} value={form.slowmode}
      onChange={rate_limit_per_user => change({ rate_limit_per_user })} />
    <Slowmode title={t("fkY5+l")} description={t("kdZU6H")} disabled={disabled} value={form.replies}
      onChange={default_thread_rate_limit_per_user => change({ default_thread_rate_limit_per_user })} />
  </Fieldset></>;
}

export function ChannelOverview({ guild, channel, onState }: ChannelSettingsPanelProps) {
  const parent = useChannel(channel.parent_id);
  const me = useCurrentUser();
  const voiceThreads = useGuildExperimentBucket(guild.id, voiceThreadExperiment) === 1;
  const id = useId();
  const [draft, setDraft] = useState<ChannelDraft>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const staff = (((me?.flags ?? 0) | (me?.public_flags ?? 0)) & 1) !== 0;
  const form = channelSettingsForm(channel, draft, parent, guild, voiceThreads, staff);
  const canManage = useAccess(() => canEditChannel(channel));
  const canSend = useCan(Permissions.SEND_MESSAGES, channel);
  const moderator = useCan(Permissions.MANAGE_THREADS, parent);
  const disabled = busy || !canManage;
  const canSave = !disabled && form.dirty && form.valid;
  useLayoutEffect(() => onState({ dirty: form.dirty, busy }), [onState, form.dirty, busy]);
  useLayoutEffect(() => () => onState({ dirty: false, busy: false }), [onState]);
  function change(fields: ChannelDraft) {
    setDraft(previous => ({ ...previous, ...fields, ...(fields.nsfw && { showSummaries: undefined }) }));
    setError("");
  }
  function reset() {
    setDraft({});
    setError("");
  }
  async function save() {
    if (!canSave) return;
    setBusy(true);
    try {
      await saveChannel(channel.id, draft);
      reset();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("4P+Xgt"));
    } finally { setBusy(false); }
  }
  return <form id={id} className="channelOverview" onSubmit={event => { event.preventDefault(); void save(); }}>
    <Text tag="h2" variant="body-lg/medium" color="text-strong">{t("/dp6yY")}</Text>
    <ChannelName channel={channel} form={form} change={change} disabled={disabled || form.thread && me?.id === channel.owner_id && !canSend} />
    {channel.type === ChannelType.GUILD_APP && channel.guild_id && <AppChannelPicker editing guildId={channel.guild_id}
      channelId={channel.id} assigned={channel.application_id} disabled={disabled} selection={draft.application}
      onChange={application => change({ application })} />}
    {form.hasTopic && <RichTextField label={t(form.forum ? "yR6HwZ" : refreshed("X8jMDh", "jfr4XO"))} value={form.topic} onChange={(topic) => change({ topic: inlineEmoji(topic) })}
      className="channelTopic" placeholder={t("71fbmh")} channel={channel} disabled={disabled} max={form.topicLimit} toolbar={form.forum ? "full" : "inline"} unicodeOnly={!form.forum} />}
    {form.hasTemplate && <TextArea label={t("qk2jdY")} placeholder={t("DDjD1H")} disabled={disabled} maxLength={256} autosize showCharacterCount
      value={form.template} onChange={template => change({ template: inlineEmoji(template) })} />}
    {form.forum && <>
      <FormDivider />
      <ForumTagSettings channel={channel} form={form} change={change} disabled={disabled} />
      <FormDivider />
      <ForumReactionSettings channel={channel} reaction={form.reaction} disabled={disabled}
        onChange={(default_reaction_emoji) => change({ default_reaction_emoji })} />
    </>}
    {channel.type === ChannelType.GUILD_VOICE && form.voice && canManage && <VoiceAppPicker channel={channel} guildId={form.voice.guildId}
      disabled={busy} selection={draft.voiceApp} onChange={voiceApp => change({ voiceApp })} />}
    <ChannelDelays form={form} change={change} disabled={disabled || form.thread && !moderator} />
    {form.thread && <ThreadOptions form={form} change={change} disabled={disabled} />}
    {form.forum && <ForumDefaults form={form} change={change} disabled={disabled} />}
    <ChannelOptions channel={channel} form={form} change={change} disabled={disabled} />
    {form.voice && <><FormDivider /><VoiceOptions key={form.voice.guildId} voice={form.voice} change={change} disabled={disabled} /></>}
    {channel.type !== ChannelType.GUILD_VOICE && <ChannelArt category={form.category} />}
    <SaveBar open={form.dirty || !!error} form={id} error={error || (form.valid ? "" : t("4P+Xgt"))} submitting={busy} disabled={!canSave} onReset={reset} />
  </form>;
}
