import { useEffect, useState } from "react";
import { Scroller, TextButton, Heading } from "@/components/common";
import { BoostGemIcon, BoostGemSlashIcon } from "@/icons";
import { t } from "@/i18n";
import { api } from "@/stores/actions/messages";
import { useMember, useMemberColor } from "@/stores/member";
import { useUser } from "@/stores/user";
import { dayDifference, formatDate, fullTimestamp } from "@/utils/dates";
import { useLocalPrefs } from "@/views/settings/prefs";
import { boostActivity, type AppliedBoost, type BoostActivity } from "./activity";

function Contribution({ guildId, event }: { guildId: string; event: BoostActivity }) {
  const { phase, timestamp, userId } = event;
  const member = useMember(guildId, userId);
  const user = useUser(userId);
  const name = member?.nick || user?.username || event.username || t("30mdIx");
  const color = useMemberColor(guildId, userId);
  const colored = useLocalPrefs((s) => s.roleStyle === "username" && !s.desaturateUserColors);
  const diff = dayDifference(timestamp, Date.now());
  const Icon = phase === "gave" ? BoostGemIcon : BoostGemSlashIcon;
  return <li className="guildBoostEvent" data-phase={phase}>
    <Icon size="sm" aria-hidden />
    <span><bdi title={name} style={{ color: colored ? color?.color : undefined }}>{name}</bdi>{" "}
      {phase === "expiring" ? t("vct4l8", { date: event.end }) : t(phase === "gave" ? "plwH8d" : "hSXjlI")}</span>
    <time title={fullTimestamp(timestamp)} dateTime={new Date(timestamp).toISOString()}>
      {diff === 0 ? t("mbs4NX") : diff === -1 ? t("ZdDLO0") : formatDate(timestamp, "L")}
    </time>
  </li>;
}

export function RecentBoosts({ guildId, count }: { guildId: string; count: number }) {
  const [events, setEvents] = useState<BoostActivity[]>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setFailed(false);
    api<AppliedBoost[]>("GET", `/guilds/${guildId}/premium/subscriptions`, undefined, { include_ended: ["true"] }, undefined, signal)
      .then((rows) => { if (!signal.aborted) setEvents(boostActivity(guildId, rows, Date.now())); },
        () => { if (!signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [guildId, count, attempt]);
  if (!failed && !events?.length) return null;
  return <section className="guildBoostActivity">
    <Heading level={2} variant="heading-sm/semibold">{t("yM9Krm")}</Heading>
    {failed ? <div role="alert">{t("R0RpRX")} <TextButton onClick={() => setAttempt((n) => n + 1)}>{t("w3ND8L")}</TextButton></div> :
      <Scroller type="thin" fade className="guildBoostEvents"><ul>{events?.map((event) => <Contribution key={event.id} guildId={guildId} event={event} />)}</ul></Scroller>}
  </section>;
}
