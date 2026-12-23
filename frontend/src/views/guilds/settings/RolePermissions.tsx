import { Button, EmptyState, FormSection, Text } from "@/components/common";
import { t, type MessageKey } from "@/i18n";
import { useExperimentBucket } from "@/stores/experiments";
import { hasPermission, Permissions, type PermissionName } from "@/utils/permissions";
import { ToggleSetting } from "@/views/settings/ui";
import { usePermissionHelp } from "../permissionDescriptions";
import { permissionLabel } from "../permissionLabels";

export const groups: [MessageKey, PermissionName[]][] = [
  ["mYck+B", ["VIEW_CHANNEL", "MANAGE_CHANNELS", "MANAGE_ROLES", "CREATE_GUILD_EXPRESSIONS", "MANAGE_GUILD_EXPRESSIONS",
    "VIEW_AUDIT_LOG", "VIEW_GUILD_ANALYTICS", "VIEW_CREATOR_MONETIZATION_ANALYTICS", "MANAGE_WEBHOOKS", "MANAGE_GUILD"]],
  ["Ny49TN", ["CREATE_INSTANT_INVITE", "CHANGE_NICKNAME", "MANAGE_NICKNAMES", "KICK_MEMBERS", "BAN_MEMBERS", "MODERATE_MEMBERS"]],
  ["cKobO5", ["SEND_MESSAGES", "SEND_MESSAGES_IN_THREADS", "CREATE_PUBLIC_THREADS", "CREATE_PRIVATE_THREADS", "EMBED_LINKS",
    "ATTACH_FILES", "ADD_REACTIONS", "USE_EXTERNAL_EMOJIS", "USE_EXTERNAL_STICKERS", "USE_EXTERNAL_SOUNDS", "MENTION_EVERYONE", "MANAGE_MESSAGES",
    "PIN_MESSAGES", "MANAGE_OFFICIAL_MESSAGES", "BYPASS_SLOWMODE", "MANAGE_THREADS", "READ_MESSAGE_HISTORY", "SEND_TTS_MESSAGES",
    "SEND_VOICE_MESSAGES", "SEND_POLLS"]],
  ["46Ra1b", ["CONNECT", "SPEAK", "STREAM", "USE_SOUNDBOARD", "USE_EXTERNAL_SOUNDS", "USE_VAD", "PRIORITY_SPEAKER",
    "MUTE_MEMBERS", "DEAFEN_MEMBERS", "MOVE_MEMBERS", "SET_VOICE_CHANNEL_STATUS"]],
  ["rrh/W6", ["USE_APPLICATION_COMMANDS", "USE_EMBEDDED_ACTIVITIES", "USE_EXTERNAL_APPS"]],
  ["yniauk", ["REQUEST_TO_SPEAK"]],
  ["b8lplT", ["CREATE_EVENTS", "MANAGE_EVENTS"]],
  ["3uI5CX", ["ADMINISTRATOR"]],
];

interface RolePermissionsProps {
  permissions: bigint;
  allowed: bigint;
  granted: bigint;
  onClear: () => void;
  guildId: string;
  visible: bigint;
  disabled: boolean;
  query: string;
  onChange: (key: PermissionName, checked: boolean) => void;
}

export function RolePermissions({ guildId, permissions, granted, allowed, visible, disabled, query, onChange, onClear }: RolePermissionsProps) {
  const active = permissions & visible;
  const locked = !hasPermission(allowed, active);
  const help = usePermissionHelp(guildId, query);
  const soundmoji = useExperimentBucket("2026-03-soundmoji-rendering") === 1;
  const sections = [];
  let count = 0;
  for (const [title, keys] of groups) {
    const rows = [];
    for (const key of keys) {
      const bit = Permissions[key];
      if (!hasPermission(visible, bit) || (key === "USE_EXTERNAL_SOUNDS" && title === "cKobO5" && !soundmoji)) continue;
      const label = key === "KICK_MEMBERS" ? t("9TxXwb") : permissionLabel(key);
      const subtitle = help(key, label);
      if (subtitle === null) continue;
      count++;
      const reason = !hasPermission(granted, bit) ? t("nOtPMM") : !hasPermission(allowed, bit) ? t("K+D+GF") : undefined;
      rows.push(<ToggleSetting key={key} title={label} value={hasPermission(permissions, bit)}
        subtitle={reason ? <>{subtitle}<Text tag="span" className="guildRoleLocked" variant="body-xs/medium" color="text-feedback-critical">{reason}</Text></> : subtitle}
        disabled={disabled || !!reason} onChange={(checked) => onChange(key, checked)} />);
    }
    if (rows.length) sections.push(<FormSection key={title} title={t(title)}>{rows}</FormSection>);
  }
  return <>
    <span className="hiddenVisually" role="status">{query.trimStart() && t("I+eHql", { count })}</span>
    {sections.length ? <div className="guildRolePermissions">
      <div title={locked ? t("IQ/6Sg") : undefined}>
        <Button size="small" variant="link" disabled={disabled || locked || !active} onClick={onClear}>{t("UYq7+O")}</Button>
      </div>
      {sections}
    </div> : <EmptyState title={t("FVJt+8")} />}
  </>;
}
