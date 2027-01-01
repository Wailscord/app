import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Clickable, ConfirmModal, cx, Heading, Modal, RadioGroup, Select, Text, TextArea, TextInput, TextButton } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import { ChannelType, type Channel } from "@/discord/types";
import { CalendarIcon, LocationIcon, StageIcon, StageLockIcon, VoiceLockIcon, VoiceNormalIcon } from "@/icons";
import { t, tx } from "@/i18n";
import { contentLink } from "@/markdown/links";
import { getGuildChannels, getEveryoneRole, useCan, useGuild } from "@/stores";
import { canReviseEvent, canShareEvent, createEventInvite, saveEvent, type EventDraft } from "@/stores/actions/events";
import { useStageAge } from "@/stores/actions/stage";
import { useAccess } from "@/stores/channelAccess";
import { readJSON, writeJSON } from "@/stores/core";
import { repeatFor } from "@/stores/eventRecurrence";
import { Active, External, Stage, Voice, eventImage, type ScheduledEvent } from "@/stores/events";
import { getCurrentUser } from "@/stores/user";
import { proxied } from "@/platform/native";
import { localTime } from "@/utils/dates";
import { hasPermission, parsePermissions, Permissions } from "@/utils/permissions";
import { AgeVerification } from "@/views/familyCenter/AgeVerification";
import { readGuildSpaceImage } from "@/views/guildSpace/images";
import { ImageCrop } from "@/views/imageCrop/ImageCrop";
import { openCreateChannelModal } from "@/views/menus/modals";
import { openModal } from "@/views/menus/shared";
import { CopyField } from "@/views/guilds/settings/CopyField";
import { ControlField } from "@/views/guilds/settings/fields";
import { hideInstantInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { StageWarningNotice } from "@/views/stage/StageWarning";
import { EventPreview } from "./GuildEvents";
import { EventSchedule } from "./EventSchedule";
import { Sparkles } from "./Sparkles";
import "./eventWizard.css";

const hour = 3_600_000;
const ageHelp = "https://support.discord.com/hc/articles/30326565624343";
const stageOffer = "wailscord-stage-channel-upsell";

type Kind = typeof Stage | typeof Voice | typeof External;
interface Draft extends EventDraft { kind?: Kind }
type Locations = readonly (Channel | null)[];

const kindOf = (channel: Channel | null): Kind => !channel ? External : channel.type === ChannelType.GUILD_STAGE_VOICE ? Stage : Voice;
const only = (locations: Locations, kind: Kind) => locations.filter((channel): channel is Channel => !!channel && kindOf(channel) === kind);

function initialDraft(event: ScheduledEvent | undefined): Draft {
  const start = event ? Date.parse(event.scheduled_start_time) : Math.round((Date.now() + hour) / hour) * hour;
  return {
    kind: event?.entity_type as Kind | undefined, name: event?.name ?? "", description: event?.description ?? "", channelId: event?.channel_id ?? null,
    location: event?.entity_metadata?.location ?? "", start: localTime(start),
    end: event?.scheduled_end_time ? localTime(event.scheduled_end_time) : "", repeat: repeatFor(event?.recurrence_rule),
  };
}

function scheduleError({ kind, start, end }: Draft, revising: boolean) {
  const from = Date.parse(start), until = Date.parse(end);
  if (!Number.isFinite(from)) return t("M73YyN");
  if (kind === External && !Number.isFinite(until)) return t("H16p/w");
  if (!revising && from < Date.now()) return t("AXR5Ss");
  if (until < from) return t("LpjF4K");
  if (until < Date.now()) return t("ViDcm2");
}

function SpeakingNotice() {
  const { restricted, teen } = useStageAge();
  if (!restricted) return null;
  return <InlineNotice type={teen ? "info" : "warning"} role="status">
    {tx(teen ? "iWGjcg" : "edpbxy", { hook: (children, key) => teen ? <a key={key} {...contentLink(ageHelp)}>{children}</a> :
      <button key={key} type="button" className="eventWizardLink" onClick={() => openModal((close) => <AgeVerification speaking onClose={close} />)}>{children}</button> })}
  </InlineNotice>;
}

function StageOffer({ guildId }: { guildId: string }) {
  const guild = useGuild(guildId);
  const [hidden, setHidden] = useState(() => readJSON<unknown>(stageOffer, false) === true);
  if (hidden || !guild) return null;
  return <div className="eventStageOffer">
    <div>
      <Heading level={3} variant="heading-sm/semibold">{t("Sx8Ezi")}</Heading>
      <Text variant="body-xs/normal">{t("JUzPhm")}</Text>
      <Text variant="body-xs/normal">{tx("Vh7rP7", { suggestionsHook: (_, key) => <span key={key} className="eventStageIdeas">
        {(["GcZzp2", "/NEGrO", "eUbuHL", "sCAZeI"] as const).map((idea) => <span key={idea}>{t(idea)}</span>)}
      </span> })}</Text>
    </div>
    <div className="eventStageOfferActions">
      <Button size="small" variant="secondary" onClick={() => openCreateChannelModal(guild)}>{t("X/3SyA")}</Button>
      <TextButton variant="secondary" textVariant="body-sm/medium" onClick={() => { writeJSON(stageOffer, true); setHidden(true); }}>{t("5E9SB9")}</TextButton>
    </div>
  </div>;
}

function everyoneSees(channel: Channel) {
  const id = channel.guild_id ?? "";
  const rule = channel.permission_overwrites?.find((entry) => entry.id === id);
  const base = parsePermissions(getEveryoneRole(id)?.permissions) & ~parsePermissions(rule?.deny) | parsePermissions(rule?.allow);
  return hasPermission(base, channel.type === ChannelType.GUILD_VOICE ? Permissions.VIEW_CHANNEL | Permissions.CONNECT : Permissions.VIEW_CHANNEL);
}

function ChannelChoice({ kind, channels, value, disabled, select }: {
  kind: Kind; channels: Channel[]; value: string | null; disabled: boolean; select(id: string): void;
}) {
  const label = t(kind === Stage ? "S7GjDz" : "7RYWCP");
  const chosen = channels.find((channel) => channel.id === value);
  return <ControlField label={label} required disabled={disabled} helperText={chosen && !everyoneSees(chosen) ? t("F3bDaX") : undefined}>
    <Select aria-label={label} disabled={disabled} value={value} onChange={select} options={channels.map((channel) => {
      const open = everyoneSees(channel);
      const Icon = kind === Stage ? open ? StageIcon : StageLockIcon : open ? VoiceNormalIcon : VoiceLockIcon;
      return { value: channel.id, label: <span className="events-line"><Icon size="md" />{channel.name}</span> };
    })} />
  </ControlField>;
}

function LocationStep({ guildId, draft, locations, active, update }: {
  guildId: string; draft: Draft; locations: Locations; active: boolean; update(patch: Partial<Draft>): void;
}) {
  const guild = useGuild(guildId);
  const manage = useCan(Permissions.MANAGE_CHANNELS, guild);
  const community = !!guild?.features.includes("COMMUNITY");
  const create = useCan(Permissions.CREATE_EVENTS, guild);
  const stages = only(locations, Stage), voices = only(locations, Voice), external = locations.includes(null);
  const empty = t(create ? "DkY+cO" : "HeF1kV");
  const { kind } = draft;
  function choose(value: string) {
    const next = Number(value) as Kind;
    const start = Date.parse(draft.start);
    update({ kind: next, channelId: next === External ? null : only(locations, next)[0]?.id ?? null, ...(next === External ? {} : { location: "" }),
      end: next === External ? localTime((Number.isFinite(start) ? start : Date.now()) + 2 * hour) : "" });
  }
  const option = (value: Kind, label: string, available: boolean, description: string, Icon: typeof StageIcon) =>
    ({ value: String(value), label, description: available ? description : value === External ? t("HeF1kV") : empty, icon: Icon, disabled: !available });
  return <>
    <StepTitle title={t("DC+Qm8")} subtitle={t("IwmXLP")} />
    <div>
    <RadioGroup aria-label={t("DC+Qm8")} value={String(kind ?? "")} disabled={active} onChange={choose} options={[
      ...(community ? [option(Stage, t("EErMzA"), stages.length > 0, t("LgALpp"), StageIcon)] : []),
      option(Voice, t("BVZqJl"), voices.length > 0, t("EV//4f"), VoiceNormalIcon),
      option(External, t("w7ipbz"), external, t("DYxrHm"), LocationIcon),
    ]} />
    {active && <Text className="eventWizardHint" variant="body-xs/normal" color="text-subtle">{t("yutP5U")}</Text>}
    </div>
    {kind === External && <TextInput autoFocus required label={t("yx785A")} placeholder={t("mkCMia")} maxLength={100} value={draft.location}
      onChange={(location) => update({ location })} />}
    {(kind === Stage || kind === Voice) && <ChannelChoice kind={kind} channels={kind === Stage ? stages : voices} value={draft.channelId}
      disabled={active} select={(channelId) => update({ channelId })} />}
    {community && kind === Voice && !stages.length && manage && <StageOffer guildId={guildId} />}
    {kind === Stage && <SpeakingNotice />}
  </>;
}

function StepTitle({ title, subtitle }: { title: string; subtitle: ReactNode }) {
  return <div className="eventWizardTitle">
    <Heading variant="heading-xl/semibold">{title}</Heading>
    <Text variant="body-sm/normal" color="text-subtle">{subtitle}</Text>
  </div>;
}

function CoverImage({ value, event, change }: { value: string | null | undefined; event?: ScheduledEvent; change(image: string | null): void }) {
  const input = useRef<HTMLInputElement>(null);
  const [crop, setCrop] = useState<{ file: File; source: string }>();
  const [error, setError] = useState("");
  const saved = event && eventImage(event);
  const image = value === undefined ? saved && proxied(saved) : value;
  async function read(file: File | undefined) {
    if (!file) return;
    setError("");
    try { setCrop({ file, source: await readGuildSpaceImage(file) }); }
    catch (reason) { setError(reason instanceof Error ? reason.message : t("+ITMYX")); }
  }
  return <div className="eventWizardField">
    <Text variant="body-md/medium">{t("Ly121e")}</Text>
    <Text variant="body-sm/normal" color="text-subtle">{t("B9C9be")}</Text>
    <input hidden ref={input} type="file" accept=".png,.jpg,.jpeg,.jfif,.webp,.avif,.gif" onChange={(e) => {
      const file = e.currentTarget.files?.[0];
      e.currentTarget.value = "";
      void read(file);
    }} />
    {image && <button type="button" className="eventWizardCover wc-focus-ring" aria-label={t("G44Xml")} onClick={() => input.current?.click()}>
      <img alt="" className="events-cover" src={image} />
    </button>}
    <div>{image ? <Button size="small" onClick={() => change(null)}>{t("gmUvO1")}</Button> :
      <Button size="small" onClick={() => input.current?.click()}>{t("vKCGYb")}</Button>}</div>
    {error && <Text role="alert" variant="body-xs/normal" color="text-feedback-critical">{error}</Text>}
    {crop && <ImageCrop {...crop} kind="event" close={() => setCrop(undefined)} apply={(data) => { setCrop(undefined); change(data); }} />}
  </div>;
}

function InfoStep({ guildId, draft, event, active, problem, error, update }: {
  guildId: string; draft: Draft; event?: ScheduledEvent; active: boolean; problem?: string; error: string; update(patch: Partial<Draft>): void;
}) {
  return <>
    <StepTitle title={t("GG6vbr")} subtitle={t("q5lgwV")} />
    {!active && draft.channelId && <StageWarningNotice key={draft.channelId} channelId={draft.channelId} guildId={guildId} />}
    <TextInput autoFocus required label={t("0HbEQ6")} placeholder={t("6/yars")} maxLength={100} autoComplete="off" error={error || undefined}
      value={draft.name} onChange={(name) => update({ name })} />
    <EventSchedule draft={draft} busy={false} startLocked={active} endRequired={draft.kind === External} update={update} />
    {problem && <Text variant="body-xs/normal" color="text-feedback-critical">{problem}</Text>}
    <TextArea label={t("+gRCC7")} placeholder={t("kWO/E8")} maxLength={1000} autosize value={draft.description}
      onChange={(description) => update({ description })} />
    <CoverImage value={draft.image} event={event} change={(image) => update({ image })} />
  </>;
}

function PreviewStep({ guildId, draft, event, error }: { guildId: string; draft: Draft; event?: ScheduledEvent; error: string }) {
  const channel = getGuildChannels(guildId).find((entry) => entry.id === draft.channelId);
  const me = getCurrentUser();
  const preview: ScheduledEvent = {
    ...event, id: event?.id ?? "0", guild_id: guildId, name: draft.name, description: draft.description, status: event?.status ?? 1,
    entity_type: draft.kind ?? External, channel_id: draft.channelId, entity_metadata: { location: draft.location || undefined },
    scheduled_start_time: new Date(draft.start).toISOString(), scheduled_end_time: draft.end ? new Date(draft.end).toISOString() : null,
    creator_id: event?.creator_id ?? me?.id, image: draft.image === undefined ? event?.image : null,
  };
  const Icon = draft.kind === External ? LocationIcon : draft.kind === Stage ? StageIcon : VoiceNormalIcon;
  return <>
    <div className="eventWizardPreview"><EventPreview event={preview} image={draft.image} /></div>
    <div className="eventWizardReview">
      <Heading variant="heading-xl/semibold">{t("yBsFE3")}</Heading>
      <Text variant="body-md/normal" color="text-subtle">{draft.kind === External ? t("KDPFi9") : tx("f55NX0", {
        channelName: channel?.name ?? "", channelHook: (children, key) => <span key={key} className="eventWizardPlace"><Icon size="custom" width={20} height={20} />{children}</span>,
      })}</Text>
    </div>
    {error && <Text role="alert" variant="body-xs/normal" color="text-feedback-critical">{error}</Text>}
  </>;
}

function ShareStep({ event, vanity, close }: { event: ScheduledEvent; vanity?: string | null; close(): void }) {
  const [code, setCode] = useState(vanity ?? undefined);
  const hidden = useStreamerMode(hideInstantInvites);
  useEffect(() => {
    if (vanity) return;
    let closed = false;
    void createEventInvite(event).then((invite) => { if (!closed) setCode(invite); }, () => { if (!closed) close(); });
    return () => { closed = true; };
  }, [event, vanity, close]);
  const link = code && `https://discord.gg/${code}?event=${event.id}`;
  return <Modal aria-label={t("UzNv7u")} onClose={close} className="eventWizard">
    <div className="eventWizardShare">
      <Sparkles><span className="eventWizardBadge"><CalendarIcon size="custom" width={30} height={30} role="img" aria-label={t("uxFcqu")} /></span></Sparkles>
      <Heading variant="heading-xl/semibold">{t("UzNv7u")}</Heading>
      <Text variant="body-md/normal">{t("UetJjH")}</Text>
      <CopyField value={link ?? ""} hiddenText={hidden ? t("6HzNgZ") : undefined} label={t("Sx/qvk")} />
      {!vanity && <Text variant="body-xs/normal">{t("T96qss", { numDays: 7 })}</Text>}
    </div>
  </Modal>;
}

const steps = ["56QlKS", "w5/ntT", "8aJzT4"] as const;

export function EventWizard({ guildId, event, locations, onClose, onSave }: {
  guildId: string; event?: ScheduledEvent; locations: Locations; onClose(): void; onSave(id: string): void;
}) {
  const guild = useGuild(guildId);
  const active = event?.status === Active;
  const [initial] = useState(() => initialDraft(event));
  const [draft, setDraft] = useState(initial);
  const [step, setStep] = useState(active ? 1 : 0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [created, setCreated] = useState<ScheduledEvent>();
  const allowed = useAccess(() => event ? canReviseEvent(event) : locations.some((channel) => (channel?.id ?? null) === draft.channelId) || !draft.kind);
  const problem = scheduleError(draft, !!event);
  const placed = draft.kind === External ? !!draft.location.trim() : !!draft.kind && !!draft.channelId;
  const valid = [placed, !problem && !!draft.name.trim() && (!event || draft !== initial), true];
  const ready = allowed && valid.slice(0, step + 1).every(Boolean);

  function update(patch: Partial<Draft>) {
    setError("");
    setDraft((current) => ({ ...current, ...patch }));
  }
  async function save() {
    if (busy) return;
    setBusy(true);
    setConfirming(false);
    try {
      const saved = await saveEvent(guildId, draft, event?.id);
      if (event || !canShareEvent(saved)) return onSave(saved.id);
      setCreated(saved);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("+gWbn7"));
      setBusy(false);
    }
  }
  function next() {
    if (!ready) return;
    if (step < 2) return setStep(step + 1);
    if (event && draft.repeat !== "none" && (draft.start !== initial.start || draft.end !== initial.end || draft.repeat !== initial.repeat)) setConfirming(true);
    else void save();
  }
  if (created) return <ShareStep event={created} vanity={guild?.vanity_url_code} close={() => onSave(created.id)} />;
  return <Modal aria-label={t(event ? "Rgy2dU" : "60lJ0C")} className="eventWizard" onClose={onClose} dismissable={!busy}
    footerInput={step > 0 && <TextButton variant="secondary" textVariant="body-sm/medium" disabled={busy} onClick={() => setStep(step - 1)}>{t("13/7kX")}</TextButton>} footer={<>
    <Button variant="secondary" disabled={busy} onClick={onClose}>{t("ETE/oC")}</Button>
    <Button disabled={!ready} submitting={busy} onClick={next}>{t(step < 2 ? "PDTjLN" : event ? "e5VEcE" : "60lJ0C")}</Button>
  </>}>
    <div className="eventWizardSteps" role="tablist">
      {steps.map((key, index) => <Clickable key={key} role="tab" aria-selected={index === step} aria-current={index === step ? "step" : undefined}
        aria-label={`${t("v2YSk/", { stepNumber: index + 1, stepCount: steps.length })}: ${t(key)}`} aria-disabled={index > step && !ready || undefined}
        className={cx("wc-focus-ring", index === step && "selected")} onClick={() => index < step ? setStep(step - 1) : index > step && next()}>
        <span className="eventWizardBar" /><Text tag="span" variant="body-xs/normal" color={index === step ? "text-brand" : "text-muted"}>{t(key)}</Text>
      </Clickable>)}
    </div>
    <div className="events-stack" key={step}>
      {step === 0 ? <LocationStep guildId={guildId} draft={draft} locations={locations} active={active} update={update} /> :
        step === 1 ? <InfoStep guildId={guildId} draft={draft} event={event} active={active} problem={problem} error={error} update={update} /> :
          <PreviewStep guildId={guildId} draft={draft} event={event} error={error} />}
      {!allowed && <Text role="alert" color="text-feedback-critical">{t("RW4lJz")}</Text>}
    </div>
    {confirming && <ConfirmModal title={t("BW1Qoh")} subtitle={t("aNCYas")} confirmText={t("e5VEcE")} cancelText={t("oEAioF")}
      onClose={() => setConfirming(false)} onConfirm={() => { void save(); }}>{tx("RWBa5X")}</ConfirmModal>}
  </Modal>;
}
