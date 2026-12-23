import { Text } from "@/components/common";
import { RelationshipType } from "@/discord/types";
import { t, tx, useLocale } from "@/i18n";
import { dateFormatter } from "@/i18n/format";
import { UnknownGameIcon } from "@/icons";
import { openAppDirectory } from "@/router";
import { useSelectedGuildId } from "@/stores/selected";
import { userAvatarURL } from "@/utils/cdn";
import { connectionCount } from "@/views/connections/ConnectionDetails";
import { snowflake } from "@/utils/snowflake";
import { containsInvite, hideInstantInvites, hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { roleAppConnection } from "./publicConnection";
import { isAccountText } from "../../utils/isAccountText";
import type { ProfileData } from "./useProfileData";
import "./profileConnections.css";

function record(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function metadata(connection: Record<string, unknown>, locale: string, hideInvites: boolean) {
  const { metadata: values, application_metadata: schema, metadata_visibility } = connection;
  if ((metadata_visibility !== undefined && metadata_visibility !== 1) || !record(values) || !record(schema)) return null;
  const items: { key: string; name: string; value?: string }[] = [];
  for (const [key, raw] of Object.entries(values)) {
    const field = schema[key];
    if (!record(field) || typeof raw !== "string" || (field.key != null && field.key !== key)) continue;
    const { name, type } = field;
    if (!isAccountText(name) || (hideInvites && containsInvite(name))) continue;
    switch (type) {
      case 1: case 2: case 3: case 4: {
        if (!/^-?\d+$/.test(raw)) break;
        const count = Number(raw);
        if (!Number.isSafeInteger(count)) break;
        items.push({ key, name, value: connectionCount(count, locale) });
        break;
      }
      case 5: case 6: {
        if (!/^\d{4}-\d\d-\d\d(?:T|$)/.test(raw)) break;
        const date = new Date(raw);
        if (Number.isFinite(date.getTime())) items.push({ key, name, value: dateFormatter(locale, "roleApp", {
          month: "short", day: "numeric", year: "numeric",
        }).format(date) });
        break;
      }
      case 7: case 8:
        if (raw === (type === 7 ? "1" : "0")) items.push({ key, name });
    }
  }
  if (!items.length) return null;
  items.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  return <div className="up-appMetadata">{items.map(({ key, name, value }) =>
    <Text key={key} variant="footnote/normal" className={value === undefined ? "up-appTag" : undefined}>
      {value === undefined ? name : tx("HLoinF", { name, value })}
    </Text>)}</div>;
}

function botIcon(bot: unknown) {
  if (!record(bot) || !snowflake(bot.id)) return null;
  const avatar = typeof bot.avatar === "string" && /^(?:a_)?[a-f0-9]{32}$/i.test(bot.avatar) ? bot.avatar : null;
  const src = userAvatarURL({ id: bot.id, avatar, bot: true }, false, 16);
  return <img src={src} width={16} height={16} alt="" className="up-appBot" />;
}

interface RoleAppProps {
  connection: unknown;
  guildId?: string | null;
  onOpen?: () => void;
  preview?: boolean;
}

function useRoleAppRow() {
  const locale = useLocale();
  const hidden = useStreamerMode(hidePersonalInformation);
  const hideInvites = useStreamerMode(hideInstantInvites);
  return function row({ connection: value, guildId, onOpen, preview }: RoleAppProps, canLeave?: (leave: () => void) => boolean) {
    if (hidden) return null;
    const connection = roleAppConnection(value);
    if (!connection) return null;
    const { application, platform_name: platform, platform_username: username, visibility } = connection;
    if (!preview && (connection.hidden || connection.revoked || connection.settings !== undefined || (visibility !== undefined && visibility !== 1))) return null;
    const { id, name, bot } = application;
    if (hideInvites && (containsInvite(name) || (platform && containsInvite(platform)) || (username && containsInvite(username)))) return null;
    function open() {
      const leave = () => { onOpen?.(); openAppDirectory(guildId, id); };
      if (!canLeave || canLeave(leave)) leave();
    }
    const icon = botIcon(bot);
    const details = metadata(connection, locale, hideInvites);
    const identity = <>
      {platform && <Text tag="bdi" variant={preview ? "body-sm/medium" : "body-sm/normal"} color={preview ? "interactive-text-default" : "text-default"}>{platform}</Text>}
      {username && <Text tag="bdi" variant={preview ? "body-sm/medium" : "body-sm/normal"} color={preview ? "interactive-text-active" : "text-default"}>{username}</Text>}
    </>;
    const poweredBy = tx("zIT9YA", { applicationHook: (_, key) => preview ?
      <span key={key} className="up-appAttribution">{icon}<bdi>{name}</bdi></span> : <bdi key={key}>{name}</bdi> });
    if (preview) return <div className="up-appPreview">
      {(platform || username) && <button type="button" className="up-appIdentity" onClick={open}>{identity}</button>}
      {details}
      <button type="button" className="up-appPowered" onClick={open}><Text tag="span" variant="body-xs/normal" color="text-muted">{poweredBy}</Text></button>
    </div>;
    return <>
      <span className="up-connectionMark">{icon ?? <UnknownGameIcon size="sm" color="currentColor" />}</span>
      <div className="up-connectionInfo up-appInfo">
        <button type="button" className="up-appIdentity" onClick={open}>{identity}<Text tag="span" variant="footnote/normal">{poweredBy}</Text></button>
        {details}
      </div>
    </>;
  };
}

export function RoleAppConnection(props: RoleAppProps) {
  const row = useRoleAppRow();
  return row(props);
}

export function ProfileApps({ data, onClose, canLeave }: {
  data: Pick<ProfileData, "user" | "profile" | "ignored" | "relationship" | "loading" | "failed">;
  onClose?: () => void;
  canLeave?: (leave: () => void) => boolean;
}) {
  const guildId = useSelectedGuildId();
  const row = useRoleAppRow();
  const { profile, user } = data;
  if (!user || data.ignored || data.relationship?.type === RelationshipType.BLOCKED || data.loading || data.failed ||
      profile?.user.id !== user.id || profile.private || !Array.isArray(profile.application_role_connections)) return null;
  const rows = [];
  for (const connection of profile.application_role_connections) {
    const content = row({ connection, guildId, onOpen: onClose }, canLeave);
    if (content) rows.push(<li key={rows.length} className="up-connection">{content}</li>);
  }
  if (!rows.length) return null;
  return <section className="up-profileSection">
    <Text variant="body-xs/medium" color="text-subtle">{t("PHjkRE")}</Text>
    <ul className="up-connectionList">{rows}</ul>
  </section>;
}
