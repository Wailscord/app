import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Avatar, Button, EmptyState, Field, FormDivider, Heading, Spinner, Text, useFieldIds } from "@/components/common";
import { SearchableSelect, type SelectOption } from "@/components/common/Select";
import type { User } from "@/discord/types";
import { t, useLocale } from "@/i18n";
import { GroupIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { getGuild, getRole, getUser, useGuild, useGuildStore } from "@/stores";
import { refreshed } from "@/stores/copyRefresh";
import { getMembers } from "@/stores/member";
import { displayAvatarURL, parsePermissions, Permissions } from "@/utils";
import { openSettings } from "@/views/settings/store";
import { useStreamerMode } from "@/views/settings/streamerMode";
import { useSettingsPermissions } from "../access";
import { AuditEntry } from "./AuditEntry";
import { AuditIcon } from "./AuditIcon";
import { filterActions } from "./records";
import { resolveLog } from "./resolve";
import { useAuditLog } from "./useAuditLog";
import "../../../forum/tags.css";
import "./auditLog.css";

const streamerArt = "https://cdn.discordapp.com/assets/content/5324ca0a8264aa1122411939df44225b50d340cec24eb1bde824e850cb32e379.svg";

const moderation = Permissions.KICK_MEMBERS | Permissions.BAN_MEMBERS | Permissions.ADMINISTRATOR | Permissions.MANAGE_CHANNELS | Permissions.MANAGE_GUILD |
  Permissions.MANAGE_MESSAGES | Permissions.MANAGE_NICKNAMES | Permissions.MANAGE_ROLES | Permissions.MANAGE_WEBHOOKS |
  Permissions.MANAGE_GUILD_EXPRESSIONS | Permissions.MOVE_MEMBERS | Permissions.MUTE_MEMBERS | Permissions.DEAFEN_MEMBERS;

function moderators(guildId: string): User[] {
  const owner = getGuild(guildId)?.owner_id;
  return getMembers(guildId).filter(({ user_id, roles }) => roles.some((id) => user_id === owner || (parsePermissions(getRole(guildId, id)?.permissions) & moderation) !== 0n))
    .map(({ user_id }) => getUser(user_id)).filter((user) => user != null);
}

interface Choice { value: string; text: string; option: SelectOption<string> }

function Filter({ label, placeholder, value, choices, onChange }: {
  label: string; placeholder: string; value: string; choices: Choice[]; onChange: (value: string) => void;
}) {
  const ids = useFieldIds();
  const options = (query: string) => {
    const text = query.trim().toLowerCase();
    return choices.filter((choice) => !text || choice.text.toLowerCase().includes(text)).map(({ option }) => option);
  };
  return <Field ids={ids} label={label}>
    <SearchableSelect label={label} placeholder={placeholder} value={value} text={choices.find((choice) => choice.value === value)?.text ?? ""}
      options={options} onChange={onChange} />
  </Field>;
}

function userChoices(guildId: string): Choice[] {
  const users = moderators(guildId).map((user) => ({ value: user.id, text: user.username, option: { value: user.id, label: <span className="auditOption">
    <Avatar size={24} src={displayAvatarURL(user, undefined, guildId, false, 48)} aria-label={user.username} /><span>{user.username}</span>
    {user.discriminator && user.discriminator !== "0" && <Text tag="span" variant="body-xs/normal" className="auditDiscriminator">#{user.discriminator}</Text>}
  </span> } }));
  const all = t("ZRFdsL");
  return [{ value: "", text: all, option: { value: "", label: <span className="auditOption"><GroupIcon size="custom" width={30} height={30} />{all}</span> } }, ...users];
}

function actionChoices(): Choice[] {
  const choice = (action: number | undefined, text: string): Choice => {
    const value = action == null ? "" : String(action);
    return { value, text, option: { value, label: <span className="auditOption"><AuditIcon action={action} />{text}</span> } };
  };
  return [choice(undefined, t("QxEVcv")), ...filterActions.map(([action, label, next]) => choice(action, t(next ? refreshed(label, next) : label)))];
}

function Filters({ guildId, list }: { guildId: string; list: ReturnType<typeof useAuditLog> }) {
  const locale = useLocale();
  const users = useMemo(() => userChoices(guildId), [guildId, locale]);
  const actions = useMemo(() => actionChoices(), [locale]);
  const { filter: { userId = "", action }, setFilter } = list;
  return <div className="auditFilters">
    <Filter label={t("hxnY/q")} placeholder={t("pYHobK")} value={userId} choices={users} onChange={(value) => setFilter({ userId: value || undefined })} />
    <Filter label={t("rautds")} placeholder={t("I288Zx")} value={action == null ? "" : String(action)} choices={actions}
      onChange={(value) => setFilter({ action: value ? Number(value) : undefined })} />
  </div>;
}

const atBottom = (scroller: Element) => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= 1;

function useOlderPages(root: RefObject<HTMLElement | null>, { logs, automatic, loadNext }: ReturnType<typeof useAuditLog>) {
  const latest = useRef(loadNext);
  latest.current = loadNext;
  const manual = automatic > 2;
  useEffect(() => {
    const scroller = root.current?.closest(".guildSettingsContent");
    if (!scroller) return;
    const load = () => { if (atBottom(scroller)) latest.current(); };
    scroller.addEventListener("scroll", load, { passive: true });
    return () => scroller.removeEventListener("scroll", load);
  }, [root]);
  useEffect(() => {
    const scroller = root.current?.closest(".guildSettingsContent");
    if (logs.length && !manual && scroller && atBottom(scroller)) latest.current(true);
  }, [root, logs.length, manual]);
  return manual;
}

function Entries({ list, leave }: { list: ReturnType<typeof useAuditLog>; leave(): void }) {
  const { logs, context } = list;
  const locale = useLocale();
  const [expanded, setExpanded] = useState<string>();
  const anchor = useRef<{ header: HTMLElement; top: number }>(undefined);
  const root = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => logs.map((log) => resolveLog(log, context)).filter((log) => log != null), [logs, context, locale]);
  useEffect(() => {
    const dialog = root.current?.closest(".guildSettings");
    const collapse = () => setExpanded(undefined);
    dialog?.addEventListener("click", collapse);
    return () => dialog?.removeEventListener("click", collapse);
  }, []);
  useLayoutEffect(() => {
    const { header, top } = anchor.current ?? {};
    anchor.current = undefined;
    if (header && top != null) header.closest(".guildSettingsContent")?.scrollBy({ top: header.getBoundingClientRect().top - top });
  }, [expanded]);
  const toggle = (id: string, header: HTMLElement) => {
    anchor.current = { header, top: header.getBoundingClientRect().top };
    setExpanded(expanded === id ? undefined : id);
  };
  return <div className="auditList" ref={root}>
    {rows.map((log) => <AuditEntry key={log.id} log={log} context={context} expanded={expanded === log.id} toggle={toggle} leave={leave} />)}
  </div>;
}

function AuditList({ guildId, leave }: { guildId: string; leave(): void }) {
  const list = useAuditLog(guildId);
  const root = useRef<HTMLElement>(null);
  const manual = useOlderPages(root, list);
  const failed = list.status === "error";
  return <section ref={root}>
    <div className="auditPageHeader">
      <Heading variant="heading-lg/semibold">{t("SPWLyT")}</Heading>
      <Filters guildId={guildId} list={list} />
    </div>
    <FormDivider className="auditDivider" />
    {list.status === "loading" ? <Spinner type="spinningCircle" /> : list.logs.length ? <Entries list={list} leave={leave} /> :
      <EmptyState className="auditEmpty" title={t(failed ? "Ww5Tjy" : "RHhk+P")}>{t(failed ? "tzkaD7" : "lNuYhh")}</EmptyState>}
    {manual && list.more && <Button className="auditMore" variant="secondary" disabled={list.loadingNext} onClick={() => list.loadNext()}>{t("Q/LSXp")}</Button>}
    {list.loadingNext && <Spinner type="spinningCircle" />}
  </section>;
}

function StreamerGuard() {
  return <section>
    <Heading variant="heading-lg/semibold">{t("SPWLyT")}</Heading>
    <FormDivider className="auditDivider" />
    <div className="auditStreamer">
      <img alt="" width={288} height={162} src={proxied(streamerArt)} />
      <Button onClick={() => openSettings("streamer-mode")}>{t("Br1ls3")}</Button>
    </div>
  </section>;
}

export function AuditLog({ guildId, leave }: { guildId: string; leave(): void }) {
  const permissions = useSettingsPermissions(useGuild(guildId));
  const unavailable = useGuildStore((s) => s.unavailable.has(guildId));
  const streaming = useStreamerMode((s) => s.enabled);
  if (unavailable || !(permissions & Permissions.VIEW_AUDIT_LOG)) return <Text role="alert">{t("RW4lJz")}</Text>;
  return streaming ? <StreamerGuard /> : <AuditList key={guildId} guildId={guildId} leave={leave} />;
}
