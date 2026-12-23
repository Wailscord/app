import { useEffect, useState } from "react";
import { Text } from "@/components/common";
import { t } from "@/i18n";
import type { Invite } from "@/stores/actions/guilds";
import { useExperimentBucket } from "@/stores/experiments";

const minute = 60_000, week = 7 * 24 * 60 * minute;

export function inviteTimeLeft(expiresAt: string | null | undefined, now: number): string | undefined {
  const left = Date.parse(expiresAt ?? "") - now;
  if (!(left > 0 && left <= week)) return;
  const minutes = Math.floor(left / minute);
  if (minutes >= 1440) return t("l7PkYW", { numDays: Math.floor(minutes / 1440) });
  if (minutes >= 60) return t("Ifgxdy", { numHours: Math.floor(minutes / 60) });
  return t("5fXjSj", { numMinutes: Math.max(1, minutes) });
}

export function InviteExpiry({ invite }: { invite: Invite }) {
  const enabled = useExperimentBucket("2026-09-invite-expiring-soon") === 1;
  const [now, setNow] = useState(Date.now);
  const text = enabled && invite.guild && !invite.target_application ? inviteTimeLeft(invite.expires_at, now) : undefined;
  const ticking = text !== undefined;
  useEffect(() => {
    if (!ticking) return;
    const timer = setInterval(() => setNow(Date.now()), minute);
    return () => clearInterval(timer);
  }, [ticking]);
  return text ? <Text tag="span" variant="body-sm/normal" color="text-muted">{text}</Text> : null;
}
