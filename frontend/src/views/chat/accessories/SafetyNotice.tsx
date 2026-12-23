import { lazy, Suspense, useState, type MouseEvent } from "react";
import { Anchor, Spinner, Text } from "@/components/common";
import type { Embed, Message } from "@/discord/types";
import { t } from "@/i18n";
import { AnnouncementsIcon, WarningIcon } from "@/icons";
import { discordURL } from "@/stores/actions/accountStanding";
import { useExperimentBucket } from "@/stores/experiments";
import { snowflake } from "@/utils/snowflake";
import { useOfficialNotice } from "./useOfficialNotice";

const StandingNoticeDetail = lazy(() => import("@/views/settings/AccountStanding").then((m) => ({ default: m.StandingNoticeDetail })));

function policyLink(value?: string) {
  const href = discordURL(value, false);
  if (!href) return;
  const { hostname, pathname } = new URL(href);
  if (hostname === "support.discord.com" ? pathname.startsWith("/hc/") : /^\/(?:guidelines|terms|safety|privacy|policies)(?:\/|$)/.test(pathname)) return href;
}

function readNotice(embed: Embed) {
  if (!Array.isArray(embed.fields)) return;
  const fields: Record<string, string> = Object.create(null);
  for (const field of embed.fields) {
    if (typeof field?.name !== "string" || typeof field.value !== "string" || field.name in fields) return;
    fields[field.name] = field.value;
  }
  const policy = embed.type === "safety_policy_notice";
  const time = policy ? fields.incident_time : fields.timestamp;
  if (!/^\d{1,10}(?:\.\d+)?$/.test(time) || Number(time) <= 0) return;
  const id = snowflake(fields.classification_id) ? fields.classification_id : undefined;
  const timestamp = Number(time) * 1000;
  if (policy) {
    if (!id) return;
    return { policy: true, timestamp, header: t("4CxGXi"), body: t("5CLb0A"), icon: "danger", danger: true, id } as const;
  }
  if (!fields.header && !fields.body) return;
  const actions = new Set(fields.ctas?.split(","));
  return { policy, timestamp, header: fields.header, body: fields.body, icon: fields.icon_type, danger: fields.theme === "danger",
    id: actions.has("policy_violation_detail") ? id : undefined,
    href: actions.has("learn_more_link") ? policyLink(fields.learn_more_link) : undefined, actions } as const;
}

function NoticeAge({ timestamp }: { timestamp: number }) {
  const capped = useExperimentBucket("2026-09-safety-warning-age-text") === 1;
  const now = new Date(), then = new Date(timestamp);
  const elapsed = now.getTime() - timestamp + (then.getTimezoneOffset() - now.getTimezoneOffset()) * 60_000;
  const daysAgo = Math.max(0, Math.floor(elapsed / 86_400_000));
  return <Text tag="span" variant="body-xs/medium" color="text-muted" className="safetyNoticeTime">{capped && daysAgo > 30 ? t("8qYr4l") : t("eevFb6", { daysAgo })}</Text>;
}

export function SafetyNotice({ message }: { message: Message }) {
  const source = useOfficialNotice(message);
  const [selected, select] = useState<{ id: string; message: Message; session: { hash: string }; owner: string; generation: number }>();
  if (!source) return null;
  const { current, session, generation, owner } = source;
  const embed = message.embeds[0];
  if (message.embeds.length !== 1 || (embed?.type !== "safety_policy_notice" && embed?.type !== "safety_system_notification")) return null;
  const notice = readNotice(embed);
  if (!notice) return null;
  const { id, href, policy, icon, danger } = notice;
  function details() {
    if (id && current()) select({ id, message, session, owner, generation });
  }
  function guardLink(event: MouseEvent) {
    if (!current()) event.preventDefault();
  }
  const content = <span className="safetyNoticeContent">
    <span className="safetyNoticeHeader">
      {icon === "danger" ? <WarningIcon size="xs" color="var(--icon-feedback-critical)" /> :
        icon === "default" && <AnnouncementsIcon size="xs" color="var(--text-link)" />}
      <Text tag="span" variant="body-md/semibold">{notice.header}</Text>
    </span>
    <NoticeAge timestamp={notice.timestamp} />
    {notice.body && <Text tag="span" variant="body-md/normal" color="text-muted" className="safetyNoticeBody">{notice.body}</Text>}
  </span>;
  return <>
    {policy ? <button type="button" className="safetyNotice safetyPolicy" onClick={details}>
      {content}<span className="safetyNoticeFooter" data-danger><span>{t("zKnzwm")}</span></span>
    </button> : <div className="safetyNotice">
      {content}
      {(id || href) && <div className="safetyNoticeFooter" data-danger={danger || undefined}>
        {Array.from(notice.actions, (action) => {
          if (action === "policy_violation_detail" && id) return <button type="button" key={action} onClick={details}>{t("QsqdXC")}</button>;
          if (action === "learn_more_link" && href) return <Anchor key={action} href={href} onClick={guardLink}>{t("8/GdRB")}</Anchor>;
          return null;
        })}
      </div>}
    </div>}
    {id && selected?.id === id && selected.message === message && selected.owner === owner && selected.session === session && selected.generation === generation &&
      <Suspense fallback={<Spinner type="spinningCircle" aria-label={t("9m2Bkk")} />}>
        <StandingNoticeDetail id={id} onClose={() => select(undefined)} />
      </Suspense>}
  </>;
}
