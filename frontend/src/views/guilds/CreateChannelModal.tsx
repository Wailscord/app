import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button, FormItem, Modal, Popout, RadioGroup, Select, Text, TextInput } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import { ChannelType, type Channel, type Guild } from "@/discord/types";
import { AnnouncementsIcon, AppsIcon, AppsLockIcon, ExperimentalLfgIcon, ForumIcon, ForumLockIcon, GlobeEarthIcon, ImageIcon,
  ImageLockIcon, LockIcon, ReactionIcon, StageIcon, TagIcon, TextIcon, TextLockIcon, VoiceLockIcon, VoiceNormalIcon } from "@/icons";
import { getLocale, t, tx, useLocale } from "@/i18n";
import { channelPath, navigate } from "@/router";
import { getChannel, useCan, useChannel, useGuild, useUserStore } from "@/stores";
import { useAccess } from "@/stores/channelAccess";
import { useExperimentStore } from "@/stores/experiments";
import { useLurkingStore } from "@/stores/lurking";
import type { ChannelAppSelection } from "@/stores/actions/appChannels";
import { canAddChannelTarget, canCloneChannel, canCreateAt, canCreatePrivate, channelCreationLifetime, channelWebContent,
  channelWebLabels, navigateAfterCreation, supportsCreation, type StoreChannelSelection } from "@/stores/actions/channelCreation";
import type { InviteGame } from "@/stores/actions/channelCreationChoices";
import { channelNameInput } from "@/stores/actions/channelName";
import { createGuildChannel } from "@/stores/actions/channels";
import type { NewChannelType } from "@/stores/actions/channelSettings";
import { fetchGuildProfile } from "@/stores/actions/guilds";
import { DiscordAPIError } from "@/stores/actions/messages";
import type { OverwriteTarget } from "@/stores/actions/overwritePolicy";
import { Permissions, STAGE_MODERATOR } from "@/utils/permissions";
import { EmojiPicker } from "@/views/expression/EmojiPicker";
import { openForumExamples } from "@/views/forum/ForumExamples";
import { ToggleSetting } from "@/views/settings/ui";
import { AppChannelPicker } from "./AppChannelPicker";
import { ChannelCreationAudience } from "./ChannelCreationAudience";
import { ControlField } from "./settings/fields";
import { ChannelGamePicker, StoreChannelPicker, useStoreChannelApplications } from "./ChannelCreationChoices";
import "./channelCreation.css";

interface CreateChannelProps {
  guildId: string;
  category: boolean;
  parentId?: string | null;
  cloneChannelId?: string;
  kind?: "voice" | "forum";
  onClose: () => void;
}

const kinds = {
  text: ChannelType.GUILD_TEXT, voice: ChannelType.GUILD_VOICE, forum: ChannelType.GUILD_FORUM, lfg: ChannelType.GUILD_FORUM,
  media: ChannelType.GUILD_MEDIA, announcement: ChannelType.GUILD_ANNOUNCEMENT, store: ChannelType.GUILD_STORE,
  stage: ChannelType.GUILD_STAGE_VOICE, app: ChannelType.GUILD_APP,
};
type Kind = keyof typeof kinds;

function channelOptions(privateChannel: boolean) {
  return [
    { value: "text", label: t("pnuRXC"), description: t("Hf5Lb+"), icon: privateChannel ? TextLockIcon : TextIcon },
    { value: "voice", label: t("Sx55Oh"), description: t("pqfkoF"), icon: privateChannel ? VoiceLockIcon : VoiceNormalIcon },
    { value: "forum", label: t("eAVID5"), description: t("iZ5pgg"), icon: privateChannel ? ForumLockIcon : ForumIcon },
    { value: "lfg", label: t("h/GwWL"), description: t("DxwBMf"), icon: ExperimentalLfgIcon },
    { value: "media", label: t("6x6fVg"), description: t("JyCrwS"), icon: privateChannel ? ImageLockIcon : ImageIcon },
    { value: "announcement", label: t("qr9dEP"), description: t("gBkfzu"), icon: AnnouncementsIcon },
    { value: "store", label: t("SxjkXf"), description: t("nmCPMC"), icon: TagIcon },
    { value: "stage", label: t("pNWst0"), description: t("VPAwgo"), icon: StageIcon },
    { value: "app", label: t("A+8d6M"), description: t("LVQQ3Z"), icon: privateChannel ? AppsLockIcon : AppsIcon },
  ] as const;
}

function WebContent({ guild, parent, type, isPrivate, flags, onChange, disabled }: {
  guild: Guild; parent?: Channel; type: NewChannelType; isPrivate: boolean; flags: number; onChange(value: number): void; disabled: boolean;
}) {
  useCan(Permissions.MANAGE_GUILD, guild);
  const policy = channelWebContent(guild, parent, type, isPrivate);
  if (!policy) return null;
  const title = <span className="channelCreate-label"><GlobeEarthIcon size="sm" />{t("uneDIi")}</span>;
  if (policy.hidden) return <ControlField layout="horizontal" label={title} description={t("MrI+fw")}>
    <Text variant="body-md/normal" color="text-muted">{t("PoWNfe")}</Text>
  </ControlField>;
  const learnMoreURL = `https://support.discord.com/hc/${getLocale().toLowerCase()}/articles/44049845164823`;
  return <ControlField label={title} description={tx("o3+MNm", { learnMoreURL })}>
    <Select aria-label={t("uneDIi")} value={String(flags)} onChange={value => onChange(Number(value))} disabled={disabled || !policy.writable}
      options={policy.options.map(value => ({ value: String(value), label: t(channelWebLabels[value | policy.server]) }))} />
  </ControlField>;
}

function AnnouncementNotice({ guildId }: { guildId: string }) {
  const [disclose, setDisclose] = useState(false);
  useEffect(() => {
    let mounted = true;
    void fetchGuildProfile(guildId).then(profile => {
      if (mounted) setDisclose(profile.visibility !== 1 && profile.visibility !== 3);
    }, () => { if (mounted) setDisclose(false); });
    return () => { mounted = false; };
  }, [guildId]);
  const documentationLink = `https://support.discord.com/hc/${getLocale().toLowerCase()}/articles/360032008192`;
  return <div className="channelCreate-notice">
    <Text variant="body-sm/normal">{tx("tI7KNX", { documentationLink })}</Text>
    {disclose && <Text variant="body-sm/normal">{t("2Ab4Id")}</Text>}
  </div>;
}

function NameField({ name, type, kind, clone, disabled, visible, examples, Icon, onChange, error }: {
  name: string; type: NewChannelType; kind: Kind; clone?: Channel; disabled: boolean; visible: boolean; examples?(): void; Icon: typeof TextIcon;
  onChange(name: string): void; error?: string;
}) {
  const input = useRef<HTMLInputElement>(null), caret = useRef<number | null>(null);
  const category = type === ChannelType.GUILD_CATEGORY;
  useLayoutEffect(() => {
    if (visible) {
      input.current?.focus();
      input.current?.select();
    }
  }, [visible]);
  useLayoutEffect(() => {
    if (caret.current != null) input.current?.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  });
  function insert(value: string) {
    const node = input.current;
    if (!node || disabled) return;
    const start = node.selectionStart ?? name.length;
    const next = name.slice(0, start) + value + name.slice(node.selectionEnd ?? start);
    if (next.length > 100) return;
    node.focus();
    caret.current = start + value.length;
    onChange(next);
  }
  return <TextInput label={t(category ? "OCAkGP" : "PVbHDl")} inputRef={input} value={name} disabled={disabled} maxLength={100}
    placeholder={t(category ? "eTVbtx" : kind === "forum" ? "5z1Xat" : "bw/b8E")} prefix={category ? undefined : <Icon size="sm" />}
    helperText={clone ? tx("s2ZzZZ", { name: `${navigateAfterCreation(type) ? "#" : ""}${clone.name ?? ""}` })
      : examples && tx("tbVWyR", { forumUpsellHook: (children, key) => <button key={key} type="button" className="anchor anchorUnderlineOnHover" onClick={examples}>{children}</button> })} error={error}
    onChange={value => {
      const normalized = channelNameInput(value, type);
      caret.current = normalized === value ? null : channelNameInput(value.slice(0, input.current?.selectionStart ?? value.length), type).length;
      onChange(normalized);
    }} trailing={<Popout position="bottom" align="right" animation="none" renderPopout={({ closePopout }) => (
      <EmojiPicker guildId={null} channelId={null} unicodeOnly onClose={closePopout} onSelect={emoji => { if (!emoji.id) insert(emoji.name); }} />
    )}><Button variant="icon-only" size="small" icon={ReactionIcon} aria-label={t("iMJO37")} disabled={disabled} /></Popout>} />;
}

export function CreateChannelModal({ guildId, category, parentId, cloneChannelId, kind, onClose }: CreateChannelProps) {
  const guild = useGuild(guildId);
  const [clone] = useState(() => getChannel(cloneChannelId));
  const origin = useChannel(parentId);
  const [categoryId] = useState(() => cloneChannelId ? clone?.parent_id ?? null : category ? null :
    origin?.guild_id === guildId && origin.type !== ChannelType.GUILD_CATEGORY ? origin.parent_id ?? null : parentId ?? null);
  const parent = useChannel(categoryId);
  const mounted = useRef(true);
  const [active] = useState(() => channelCreationLifetime(() => mounted.current));
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useLurkingStore(state => state.generation);
  useUserStore(state => state.authSession);
  useExperimentStore(state => state.v);
  const allowed = useAccess(() => canCreateAt(guildId, categoryId) && (cloneChannelId == null ||
    !!clone && clone.guild_id === guildId && clone.id === cloneChannelId && canCloneChannel(clone)));
  if (!allowed || !guild || !active()) return <Modal title={t(cloneChannelId ? "dEaPc4" : category ? "ISN+NM" : "fUYU+j")} onClose={onClose}>
    <Text role="alert" color="text-feedback-critical">{t("RW4lJz")}</Text>
  </Modal>;
  return <ChannelForm guild={guild} parent={parent} category={clone ? clone.type === ChannelType.GUILD_CATEGORY : category}
    clone={clone} kind={kind} active={active} onClosing={() => { mounted.current = false; }} onClose={onClose} />;
}

interface FormProps {
  guild: Guild;
  category: boolean;
  parent?: Channel;
  clone?: Channel;
  kind?: "voice" | "forum";
  active(): boolean;
  onClosing(): void;
  onClose(): void;
}

interface Draft {
  name: string;
  kind: Kind;
  isPrivate: boolean;
  flags: number;
  application?: ChannelAppSelection;
  store?: StoreChannelSelection;
  game?: InviteGame;
  targets: OverwriteTarget[];
  audience: boolean;
}

function useCreation({ guild, category, parent, clone, kind: initial, active, onClose }: FormProps) {
  const guildId = guild.id, parentId = parent?.id ?? null;
  const [draft, setDraft] = useState<Draft>(() => ({
    kind: channelOptions(false).find(item => kinds[item.value] === clone?.type)?.value ?? initial ?? "text",
    name: clone?.name ?? (initial === "forum" ? t("5z1Xat") : ""), isPrivate: false, flags: 0, targets: [], audience: false,
  }));
  const { kind, name, isPrivate, flags, application, store, game, targets, audience } = draft;
  const [error, setError] = useState("");
  const [fieldError, setFieldError] = useState("");
  const update = useCallback((patch: Partial<Draft>) => {
    setDraft(current => ({ ...current, ...patch }));
    setError("");
    if (patch.name != null) setFieldError("");
  }, []);
  const setStore = useCallback((next?: StoreChannelSelection) => update({ store: next }), [update]);
  const [busy, setBusy] = useState(false);
  const type = category ? ChannelType.GUILD_CATEGORY : kinds[kind];
  const stage = type === ChannelType.GUILD_STAGE_VOICE;
  const choosesAudience = !clone && (isPrivate || stage);
  const { apps, retry } = useStoreChannelApplications(guildId, parentId, !category && (!clone || kind === "store") && guild.features.includes("COMMERCE"));
  const supported = supportsCreation(guild, type, kind === "lfg");
  const canModerate = useCan(STAGE_MODERATOR | Permissions.MANAGE_ROLES, parent ?? guild);
  const privacy = useAccess(() => canCreatePrivate(guild, parent, type));
  const canView = useCan(Permissions.VIEW_CHANNEL, guild);
  const canConnect = useCan(Permissions.CONNECT, guild);
  const validTargets = useAccess(() => targets.every(target => canAddChannelTarget(guild, target, stage)));
  const blocked = !supported || isPrivate && !privacy || !validTargets || stage && !!targets.length && !canModerate;
  const canSubmit = !busy && !blocked && !!name.trim() && name.length <= 100 && (kind !== "app" || !!clone || !!application) &&
    (kind !== "lfg" || !!game) && (kind !== "store" || !!store && !!apps?.rows.length);
  function changeKind(next: Kind) {
    update({ kind: next, name: channelNameInput(name, kinds[next]), isPrivate: next !== "stage" && next !== "announcement" && isPrivate,
      application: undefined, store: undefined, game: undefined, targets: [], flags: 0 });
  }
  async function submit() {
    if (!canSubmit || !active()) return;
    setError(""); setFieldError("");
    if (!audience && choosesAudience) { update({ audience: true }); return; }
    setBusy(true);
    try {
      const created = await createGuildChannel(guildId, name, type, parentId, isPrivate, application,
        { clone, targets, contentFlags: flags, gameId: game?.id, store, mounted: active });
      if (!active()) return;
      onClose();
      if (navigateAfterCreation(type)) navigate(channelPath(guildId, created.id));
    } catch (reason) {
      if (!active()) return;
      const body = reason instanceof DiscordAPIError ? reason.body : undefined;
      const invalid = body && "name" in body ? body.name : undefined;
      const message = Array.isArray(invalid) ? invalid.join(", ") : typeof invalid === "string" ? invalid : "";
      if (message && !audience) setFieldError(message);
      else setError(message || (typeof body?.message === "string" && body.message) || t("fEptJP"));
      setBusy(false);
    }
  }
  const permissionError = isPrivate && (!canView || (!canConnect && (category || kind === "voice")))
    ? tx(category ? "PhnARV" : kind === "voice" ? "iZAMty" : "ZDtA0T") : t("RW4lJz");
  return { draft, update, setStore, type, stage, apps, retry, choosesAudience, busy, canModerate, supported,
    canSubmit, error: blocked ? permissionError : error, fieldError, changeKind, submit };
}

function ChannelForm(props: FormProps) {
  const { guild, parent, category, clone, onClosing, onClose } = props;
  const guildId = guild.id, parentId = parent?.id ?? null, form = useId();
  const { draft, update, setStore, type, stage, apps, retry, choosesAudience, busy, canModerate, supported,
    canSubmit, error, fieldError, changeKind, submit } = useCreation(props);
  const { kind, isPrivate, flags, name, application, store, game, targets, audience } = draft;
  const locale = useLocale();
  const options = useMemo(() => channelOptions(isPrivate), [isPrivate, locale]);
  const Icon = options.find(row => row.value === kind)?.icon ?? TextIcon;
  const confirm = t(category ? "ISN+NM" : "fUYU+j");
  const title = audience ? t(stage ? "S/6zHM" : "dMJ3Y6") : clone ? t("dEaPc4") : confirm;
  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (audience && body.current) body.current.scrollTop = 0;
  }, [audience]);
  return <Modal className="channelCreate" bodyRef={body} title={title} onClosing={onClosing} onClose={onClose}
    subtitle={audience ? <span className="channelCreate-label">{!category && <Icon size="sm" />}<bdi>{name}</bdi></span>
      : parent?.name ? t("L1zJgb", { categoryName: parent.name }) : undefined}
    footer={<>
      <Button variant="secondary" disabled={busy} onClick={() => {
        if (audience) update({ audience: false }); else { onClosing(); onClose(); }
      }}>{t(audience ? "13/7kX" : "ETE/oC")}</Button>
      <Button type="submit" form={form} disabled={!canSubmit} submitting={busy}>
        {audience ? targets.length ? confirm : t("5Wxrcd") : choosesAudience ? t("PDTjLN") : confirm}
      </Button>
    </>}>
    <form id={form} onSubmit={event => { event.preventDefault(); void submit(); }}>
      <div className="guilds-form channelCreate-info" hidden={audience}>
        {!category && !clone && <FormItem title={t("7ZcXG2")}>
          <RadioGroup<Kind> aria-label={t("7ZcXG2")} value={kind} onChange={changeKind} disabled={busy}
            options={options.filter(row => supportsCreation(guild, kinds[row.value], row.value === "lfg") && (row.value !== "store" || !!apps?.rows.length))} />
        </FormItem>}
        <NameField type={type} kind={kind} name={name} Icon={Icon} disabled={busy} visible={!audience} clone={clone} error={fieldError}
          examples={props.kind === "forum" ? () => openForumExamples(guildId) : undefined}
          onChange={name => update({ name })} />
        {kind === "store" && (apps?.rows.length ? <StoreChannelPicker apps={apps} initialId={clone?.application_id} selection={store} onChange={setStore} disabled={busy} />
          : apps !== undefined && <div role="alert">{t("Sd9D/R")} <Button variant="secondary" onClick={retry}>{t("w3ND8L")}</Button></div>)}
        {kind === "lfg" && <ChannelGamePicker guildId={guildId} parentId={parentId} game={game} disabled={busy || !supported} onChange={game => update({ game })} />}
        {kind === "app" && !clone && <AppChannelPicker editing={false} guildId={guildId} channelId={parentId} disabled={busy}
          selection={application} onChange={application => update({ application })} />}
        {kind === "announcement" && <AnnouncementNotice guildId={guildId} />}
        {!clone && !stage && kind !== "announcement" && <ToggleSetting title={<span className="channelCreate-label"><LockIcon size="sm" />
          {t(category ? "lEPAZ5" : "aUI70g")}</span>} subtitle={t(category ? "RQUk61" : "YguuKq")} value={isPrivate} disabled={busy}
          onChange={isPrivate => update({ isPrivate, flags: 0, targets: [] })} />}
        {!clone && <WebContent guild={guild} parent={parent} type={type} isPrivate={isPrivate} flags={flags} onChange={flags => update({ flags })} disabled={busy} />}
      </div>
      {audience && <ChannelCreationAudience guild={guild} stage={stage} selected={targets} onChange={targets => update({ targets })} disabled={busy || stage && !canModerate} />}
      {error && <div className="channelCreate-error"><InlineNotice type="critical" role="alert">{error}</InlineNotice></div>}
    </form>
  </Modal>;
}
