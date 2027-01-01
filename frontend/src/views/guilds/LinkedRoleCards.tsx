import { Browser } from "@wailsio/runtime";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Avatar, cx, Spinner, Tag, Text, Tooltip, type AvatarSize } from "@/components/common";
import type { Role } from "@/discord/types";
import { t } from "@/i18n";
import { CheckmarkLargeIcon, CheckmarkSmallIcon, ChevronSmallRightIcon, CircleInformationIcon, FlowerStarIcon, LinkIcon } from "@/icons";
import { isMock } from "@/platform/native";
import { displayAvatarURL } from "@/utils";
import { luminance } from "@/utils/clientTheme";
import { roleColor } from "@/utils/colors";
import { roleIconSource } from "@/utils/roleIcon";
import { contrast } from "@/utils/textContrast";
import { ProviderMark } from "@/views/connections/ProviderMark";
import { useProviderConnection } from "@/views/connections/useProviderConnection";
import { confirmExternalLink } from "@/views/links/ConfirmExternalLink";
import { isConnectionProvider, type ConnectionProvider } from "@/views/settings/connectionProviders";
import { getEffectiveTheme, subscribeAppearance } from "@/views/settings/prefs";
import { officialApplications } from "./linkedRoleIdentity";
import {
  assertRoleAccess, requirementName, requirementText, type Eligibility, type RoleApplication, type RoleSession, type RoleSource,
} from "./linkedRoleRequirements";

const VERIFIED_BOT = 1 << 16;
const deprecated = new Set(["battlenet", "leagueoflegends", "riotgames"]);

export const useLightTheme = () => useSyncExternalStore(subscribeAppearance, getEffectiveTheme, () => "dark") === "light";

export function LinkedRoleIcon({ role }: { role: Role }) {
  const icon = roleIconSource(role, 24);
  if (icon) return <img className="linkedRoles-icon" src={icon} width={24} height={24} alt="" />;
  const level = luminance(role.color);
  const white = !!role.color && contrast(level, luminance(0xffffff)) >= contrast(level, luminance(0x36373e));
  return <span className="linkedRoles-icon" style={{ background: roleColor(role)?.color ?? "var(--primary-300)", color: white ? "var(--white)" : "var(--primary-630)" }}>
    <LinkIcon size="custom" width={18} height={18} color="currentColor" />
  </span>;
}

export function SourceIcon({ source: { type, bot }, size }: { source: Pick<RoleSource, "type" | "bot">; size: AvatarSize }) {
  const light = useLightTheme();
  if (bot) return <Avatar aria-hidden size={size} src={displayAvatarURL(bot, undefined, null)} />;
  return isConnectionProvider(type) ? <ProviderMark provider={type} light={light} size={size} /> : null;
}

interface CardProps { rules: Eligibility[number]; passed: boolean; retry: boolean; locked: boolean }

interface CardAction { busy?: boolean; error?: ReactNode; connect?: () => void }

function CardEnd({ passed, retry, busy, enabled }: { passed: boolean; retry: boolean; busy?: boolean; enabled: boolean }) {
  if (passed) return <CheckmarkLargeIcon size="custom" width={20} height={20} color="var(--text-feedback-positive)" />;
  if (busy) return <Spinner />;
  if (!enabled) return <Text variant="body-md/medium" color="text-muted">{t("cEts68")}</Text>;
  return retry ? <Text variant="body-md/medium" color="text-link" className="linkedRoles-retry">{t("5911Lb")}</Text>
    : <ChevronSmallRightIcon size="md" color="var(--interactive-text-default)" />;
}

function RequirementCard({ rules, passed, retry, locked, busy, error, connect }: CardProps & CardAction) {
  const rule = rules[0], type = rule.connection_type, bot = rule.application?.bot;
  const old = deprecated.has(type);
  const hint = old ? t("Rzz1Xs", { platformName: requirementName(rule) }) : type === "steam" ? t("NcZh6K") : undefined;
  const enabled = !!connect && !old;
  const official = !!rule.application_id && officialApplications.has(rule.application_id);
  return <button type="button" className={cx("linkedRoles-card wc-focus-ring", passed && "passed", !passed && !enabled && "off")}
    aria-disabled={passed || locked || busy || !enabled} onClick={() => { if (!passed && !locked && !busy && enabled) connect?.(); }}>
    {!passed && retry && <span className="linkedRoles-failed"><Text tag="span" variant="body-xs/normal" color="text-overlay-light">{t("UB3hKo")}</Text></span>}
    <SourceIcon source={{ type, bot }} size={32} />
    <span className="linkedRoles-label">
      <span className="linkedRoles-provider">
        <Text tag="span" variant="body-md/medium" color="text-strong">{requirementName(rule)}</Text>
        {official ? <Tooltip text={t("T3PvV4")}><span className="linkedRoles-official" role="img" aria-label={t("T3PvV4")}><FlowerStarIcon width={16} height={16} color="currentColor" />
          <CheckmarkSmallIcon size="custom" width={16} height={16} color="var(--white)" /></span></Tooltip>
          : bot && <Tag verified={!!((bot.public_flags ?? 0) & VERIFIED_BOT)} />}
        {hint && <Tooltip text={hint}><span className="linkedRoles-hint" role="img" aria-label={hint}><CircleInformationIcon size="xs" color="currentColor" /></span></Tooltip>}
      </span>
      {rules.map((entry, i) => {
        const text = requirementText(entry, "demand");
        return text && <Text key={i} tag="span" variant="body-xs/normal" color={entry.result ? "text-default" : "text-feedback-critical"}>{text}</Text>;
      })}
      {error && <Text tag="span" role="alert" variant="body-xs/normal" color="text-feedback-critical">{error}</Text>}
    </span>
    <CardEnd passed={passed} retry={retry} busy={busy} enabled={enabled} />
  </button>;
}

export function ProviderCard({ provider, onStart, ...card }: CardProps & { provider: ConnectionProvider; onStart: (provider: ConnectionProvider) => void }) {
  const { connect, pending, error } = useProviderConnection();
  return <RequirementCard {...card} busy={!!pending} error={error} connect={() => { onStart(provider); void connect(provider); }} />;
}

export function AppCard({ guildId, roleId, session, app, selected, selectApp, refresh, ...card }: CardProps & {
  guildId: string; roleId: string; session: RoleSession; app?: RoleApplication; selected: boolean; selectApp: (id: string) => void; refresh: () => void;
}) {
  const verification = useRef<AbortController | null>(null);
  const [opening, setOpening] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => () => verification.current?.abort(), []);
  useEffect(() => {
    if (!selected || card.passed) return;
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [selected, card.passed, refresh]);

  async function open({ id, verificationURL: url }: RoleApplication) {
    if (verification.current || !url) return;
    const request = new AbortController();
    verification.current = request;
    setOpening(true);
    setFailed(false);
    try {
      const account = assertRoleAccess(session, guildId, roleId, false);
      if (!await confirmExternalLink(url, account, request.signal) || request.signal.aborted) return;
      assertRoleAccess(session, guildId, roleId, false);
      selectApp(id);
      if (isMock) window.open(url.href, "_blank", "noopener,noreferrer");
      else await Browser.OpenURL(url.href);
    } catch {
      if (!request.signal.aborted) setFailed(true);
    } finally {
      verification.current = null;
      if (!request.signal.aborted) setOpening(false);
    }
  }

  return <RequirementCard {...card} busy={opening} error={failed && t("1RD2jW")} connect={app?.verificationURL && (() => void open(app))} />;
}

export function PlainCard(card: CardProps) {
  return <RequirementCard {...card} />;
}
