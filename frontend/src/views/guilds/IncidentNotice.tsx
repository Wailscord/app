import type { ReactElement } from "react";
import { Button, Heading, Text } from "@/components/common";
import { getLocale, t } from "@/i18n";
import { LockIcon, ShieldIcon, XSmallIcon } from "@/icons";
import { channelPath, navigate, useRoute } from "@/router";
import { canManageIncident, canWriteIncident, useIncident, type GuildIncident } from "@/stores/actions/guildIncidents";
import { useAccess } from "@/stores/channelAccess";
import { useGuild } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import { canAccessMemberSafety } from "@/stores/memberSafety";
import { useNoticeDismissal } from "@/stores/noticeDismissal";
import { setting, useUserSetting } from "@/stores/userSettings";
import { guildIconURL } from "@/utils/cdn";
import { openResolveIncident } from "./ResolveIncident";
import { openSecurityActions } from "./SecurityActions";

function format(time: number) {
  return new Date(time).toLocaleString(getLocale(), { month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function pauseMessage(guildName: string, { invites, dms }: GuildIncident) {
  if (invites && invites === dms) return t("hCZitf", { guildName, time: format(dms) });
  const dm = dms ? t("HNKxf+", { guildName, time: format(dms) }) : "";
  const join = invites ? t("M3iSyL", { guildName, time: format(invites) }) : "";
  return dm && join ? `${dm}. ${join}` : dm || join;
}

export function IncidentNotice({ guildId, account, fallback }: { guildId: string; account: string; fallback: ReactElement }) {
  const guild = useGuild(guildId);
  const incident = useIncident(guild);
  const { invites, dms, raid, spam } = incident;
  const route = useRoute();
  const connected = useLurkingStore((s) => s.connected);
  const allowed = useAccess(() => canManageIncident(guildId));
  const members = useAccess(() => canAccessMemberSafety(guildId));
  const muted = useUserSetting(() => setting("guilds", "guilds", guildId, "disableRaidAlertNag") === true);
  const { dismissed, dismiss } = useNoticeDismissal(`hideGuildRaidDetectionNotice:${account}:${guildId}`);
  if (!guild || !connected || !allowed || muted || dismissed || !(invites || dms || raid || spam)) return fallback;
  const paused = !!(invites || dms);
  function review() {
    if (!paused && canAccessMemberSafety(guildId)) navigate(channelPath(guildId, "member-safety"));
    else openSecurityActions(guildId);
  }
  return <div className={`notice_notice guildIncidentNotice ${paused ? "notice_colorNeutral" : "notice_colorWarning"}`} role="status">
    {guild.icon && <img alt="" src={guildIconURL(guild, 24)} />}
    {paused ? pauseMessage(guild.name, incident) : t(raid ? "tZTx2E" : "1bSmxr", { guildName: guild.name })}
    {(paused || !members || route.name !== "member-safety") && <button className="notice_button wc-focus-ring" onClick={review}>
      {paused && <LockIcon size="xs" />}{t(paused ? "c+7oa7" : "zDJDhr")}
    </button>}
    <button className="notice_closeButton wc-focus-ring" aria-label={t("WAI6xu")} onClick={() => dismiss(Date.now() + 3 * 3_600_000)}><XSmallIcon size="sm" className="notice_closeIcon" /></button>
  </div>;
}

export function MemberIncident({ guildId }: { guildId: string }) {
  const guild = useGuild(guildId);
  const incident = useIncident(guild);
  const connected = useLurkingStore((s) => s.connected);
  const allowed = useAccess(() => canManageIncident(guildId));
  const writable = useAccess(() => canWriteIncident(guildId));
  const { raid, spam, invites, dms } = incident;
  const paused = !!(invites || dms);
  if (!guild || !connected || !allowed || !(raid || spam || paused)) return null;
  return <section className="memberIncident" data-paused={paused}>
    <ShieldIcon size="md" />
    <div className="memberIncidentText">
      <Heading variant="heading-lg/semibold">{paused ? t(invites && dms ? "CEygF8" : invites ? "Q1QrAi" : "Wmbjcz") : t(raid ? "4nbAta" : "raRxxT")}</Heading>
      <Text variant="body-sm/medium">{paused ? pauseMessage(guild.name, incident) : t("4QIIZl", { dateTime: format(raid || spam) })}</Text>
    </div>
    <div className="memberIncidentButtons">
      {writable && !!(raid || spam) && <Button size="small" variant="secondary" onClick={() => openResolveIncident(guildId)}>{t("ISiXba")}</Button>}
      <Button size="small" variant={paused ? "brand" : "danger"} onClick={() => openSecurityActions(guildId)}>{t(paused ? "e1bMNf" : "UgXhdn")}</Button>
    </div>
  </section>;
}
