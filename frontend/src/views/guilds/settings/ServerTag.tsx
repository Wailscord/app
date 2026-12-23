import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Anchor, Avatar, Button, Heading, Spinner, Switch, Text } from "@/components/common";
import { standardBadges, validServerTag, type ServerTagFields } from "@/discord/serverTag";
import { getLocale, t, tx } from "@/i18n";
import { TagBadge } from "@/icons/TagBadge";
import { useCurrentUser, useMember } from "@/stores";
import { DiscordAPIError } from "@/stores/actions/messages";
import { canEditServerProfile } from "@/stores/actions/serverEditor";
import { sameTag, serverTagEditor } from "@/stores/actions/serverTag";
import { useAccess } from "@/stores/channelAccess";
import { savePrimaryGuild } from "@/stores/actions/account";
import { activePrimaryGuild, serverTagOption } from "@/stores/primaryGuild";
import { assetURL, displayAvatarURL } from "@/utils/cdn";
import { displayName } from "@/utils/names";
import { TagLabel } from "../ServerTag";
import type { ServerEditorProps } from "./ServerEditor";
import { BadgePicker, TagColors, TagUnlock } from "./TagPickers";
import "./serverTag.css";

const sample = [
  ["Roka", "63ba020bd94f5aa7.png", "brand-400", "bpghV6"],
  ["hongo", "b3bf0f228e81646c.png", "green-230", "rnpv79"],
  ["Lily", "078dd9c18a53308b.png", "orange-300", "u7tjsh"],
  ["sharon", "af4a454ae5f11185.png", "brand-400", "GlWVJH"],
  ["Lily", "078dd9c18a53308b.png", "orange-300", "AIp9hh"],
] as const;

export function TagPreview({ label }: { label: ReactNode }) {
  return <div className="serverTagSample" aria-hidden>{sample.map(([user, avatar, color, message], index) =>
    <div key={message} className="serverTagMessage">
      <Avatar size={40} src={assetURL(avatar)} aria-hidden />
      <div>
        <div className="serverTagName"><strong style={{ color: `var(--${color})` }}>{user}</strong>
          {index === 2 && label}
        </div>
        {t(message)}
      </div>
    </div>)}</div>;
}

function TagFields({ value, original, guild, enabled, blocked, invalid, change, navigate }: Pick<ServerEditorProps, "guild" | "navigate"> & {
  value: ServerTagFields; original: ServerTagFields; enabled: boolean; blocked: boolean; invalid: boolean;
  change: (patch: Partial<ServerTagFields>) => void;
}) {
  const field = useId();
  const badge = value.badge ?? standardBadges[0];
  return <fieldset className="serverTagFields" disabled={!enabled || blocked} inert={!enabled}>
    <section>
      <label htmlFor={field}>{t("tN+8pD")}</label>
      <div className="serverTagInputRow">
        <div className="serverTagInput">
          <TagBadge badge={badge} size={40} primary={value.badge_color_primary} secondary={value.badge_color_secondary} />
          <input id={field} placeholder="WUMP" maxLength={4} disabled={!enabled || blocked}
            spellCheck={false} autoComplete="off" value={value.tag ?? ""} onChange={(event) => change({ tag: event.target.value })}
            aria-describedby={field + "-hint"} aria-invalid={invalid} />
        </div>
        <Text id={field + "-hint"} variant="body-xs/medium" color="text-muted">{t("CrHXHt")}</Text>
      </div>
      {original.tag !== value.tag && <div className="serverTagNotice">{tx("4ZKDXq", {
        articleUrl: `https://support.discord.com/hc/${getLocale().toLowerCase()}/articles/31444248479639`,
        $link: (children, key, url) => <Anchor key={key} href={url}>{children}</Anchor>,
      })}</div>}
    </section>
    <BadgePicker guildId={guild.id} features={guild.features} value={value} change={change} unlock={() => navigate("badge-packs")} />
    <TagColors value={value} change={change} />
  </fieldset>;
}

function TagSidebar({ guild, value, enabled, blocked, adopting, adopt }: Pick<ServerEditorProps, "guild"> & {
  value: ServerTagFields; enabled: boolean; blocked: boolean; adopting: boolean; adopt(): void;
}) {
  const me = useCurrentUser();
  const member = useMember(guild.id, me?.id);
  if (!me) return null;
  const tag = enabled && serverTagOption(guild, me.id);
  const adopted = activePrimaryGuild(me)?.identity_guild_id === guild.id;
  return <aside className="serverTagPreview">
    <TagPreview label={<span className="guildTag-label"><TagBadge badge={value.badge ?? standardBadges[0]} size={12}
      primary={value.badge_color_primary} secondary={value.badge_color_secondary} />{value.tag || "WUMP"}</span>} />
    {tag && <div className="serverTagAdopt">
      <Text variant="body-xs/medium" color="text-muted">{t(adopted ? "6xBCpG" : "eSRKez")}</Text>
      <div className="serverTagMessage">
        <Avatar size={40} src={displayAvatarURL(me, member, guild.id)} aria-hidden />
        <div><div className="serverTagName"><strong>{displayName(me, member)}</strong><TagLabel tag={tag} /></div>{t("6OSasb")}</div>
      </div>
      <Button fullWidth disabled={adopted || blocked} submitting={adopting} onClick={adopt}>{t("cQDYRu")}</Button>
    </div>}
  </aside>;
}

type Editor = ReturnType<typeof serverTagEditor>;
type Loaded = Awaited<ReturnType<Editor["load"]>>;

function TagDescription({ navigate, busy, visible }: Pick<ServerEditorProps, "navigate" | "busy"> & { visible: boolean }) {
  const link = (tab: string, key: string, children: React.ReactNode) => <button key={key} type="button" className="guildSafetyLink"
    disabled={busy} onClick={() => navigate(tab)}>{children}</button>;
  return <>
    <Text variant="body-sm/medium" color="text-subtle">{tx("655Uny", {
      onClickServerProfile: "profile", onClickApplyToJoin: "access",
      $link: (children, key, tab) => link(tab === "profile" ? "profile" : "access", key, children),
    })}</Text>
    {!visible && <div className="serverTagNotice">{tx("CRbkIz", {
      $link: (children, key) => link("profile-visibility", key, children),
    })}</div>}
  </>;
}

function TagForm({ guild, busy, onState, navigate }: ServerEditorProps) {
  const me = useCurrentUser();
  const mounted = useRef(false);
  const [editor] = useState(() => serverTagEditor(guild.id, () => mounted.current));
  const [loaded, setLoaded] = useState<Loaded>();
  const [draft, setDraft] = useState<ServerTagFields>();
  const [pending, setPending] = useState<"save" | "adopt">();
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  const switchId = useId();
  const dirty = !!draft && !!loaded && !sameTag(draft, loaded.value);
  const unlocked = guild.features.includes("GUILD_TAGS");
  const blocked = busy || !!pending;
  useLayoutEffect(() => () => onState({ dirty: false, busy: false }), [onState]);
  useLayoutEffect(() => onState({ dirty, busy: !!pending }), [dirty, pending, onState]);
  useLayoutEffect(() => {
    mounted.current = true;
    let active = true;
    void editor.load().then((profile) => { if (active) setLoaded(profile); }, () => { if (active) setError(t("4sILBU")); });
    return () => { active = false; mounted.current = false; };
  }, [editor, attempt]);
  if (!loaded || !me) return error ? <div className="guildSettingsRow" role="alert">{error}
    <Button variant="secondary" onClick={() => { setError(""); retry(attempt + 1); }}>{t("w3ND8L")}</Button>
  </div> : <Spinner aria-label={t("pfChQr")} />;

  const value = draft ?? loaded.value;
  const enabled = unlocked && value.tag !== null;
  const badge = value.badge ?? standardBadges[0];
  const conflict = !editor.current() && pending !== "save";
  const valid = !conflict && validServerTag(value, guild.features, loaded.value);
  const change = (patch: Partial<ServerTagFields>) => {
    if (blocked || !unlocked) return;
    setError("");
    setDraft({ ...value, ...patch });
  };
  const submit = async (action: "save" | "adopt") => {
    if (blocked || !editor.current() || !canEditServerProfile(guild.id)) return;
    if (action === "save" ? !valid || !dirty : !enabled || !serverTagOption(guild, me.id) || activePrimaryGuild(me)?.identity_guild_id === guild.id) return;
    setPending(action);
    setError("");
    try {
      if (action === "save") {
        const saved = await editor.save(loaded.value, value);
        setLoaded({ ...loaded, value: saved });
        setDraft(undefined);
      } else {
        await savePrimaryGuild(me.id, guild.id, () => mounted.current && canEditServerProfile(guild.id));
      }
    } catch (error) {
      setError(t(action === "save" && error instanceof DiscordAPIError && error.status === 429 ? "bFRS/s" : "4sILBU"));
    } finally { setPending(undefined); }
  };
  return <section className="serverTagEditor">
    <Heading level={2} variant="heading-lg/semibold">{t("mf2OwH")}</Heading>
    <div className="serverTagColumns">
      <div className="serverTagControls">
        <TagDescription navigate={navigate} busy={blocked} visible={loaded.visible} />
        {unlocked ? <div className="serverTagSwitch">
          <label htmlFor={switchId}>{t("1zams8")}</label>
          <Switch id={switchId} checked={enabled} disabled={blocked} onChange={(on) => change(on ? { tag: "", badge } : { tag: null })} />
        </div> : <TagUnlock onClick={() => navigate("boosts")} />}
        <TagFields value={value} original={loaded.value} guild={guild} enabled={enabled} blocked={blocked} invalid={dirty && !valid}
          change={change} navigate={navigate} />
      </div>
      <TagSidebar guild={guild} value={value} enabled={enabled} blocked={blocked || conflict} adopting={pending === "adopt"}
        adopt={() => void submit("adopt")} />
    </div>
    {(dirty || error || conflict) && <div className="serverEditorNotice">
      {error || conflict ? <Text role="alert" color="text-feedback-critical">{error || t("4sILBU")}</Text> : <Text role="status">{t("GP7JLE")}</Text>}
      <Button variant="secondary" disabled={blocked} onClick={() => {
        setError(""); setDraft(undefined);
        if (conflict) { setLoaded(undefined); retry(attempt + 1); }
      }}>{t("Rtib2H")}</Button>
      <Button disabled={!dirty || !valid || blocked} submitting={pending === "save"} onClick={() => void submit("save")}>{t("XYBEaV")}</Button>
    </div>}
  </section>;
}

export default function ServerTag(props: ServerEditorProps) {
  const { guild } = props;
  const allowed = useAccess(() => canEditServerProfile(guild.id));
  const key = `${guild.id}:${guild.features.includes("GUILD_TAGS")}`;
  return allowed ? <TagForm key={key} {...props} /> : <Text role="alert">{t("RW4lJz")}</Text>;
}
