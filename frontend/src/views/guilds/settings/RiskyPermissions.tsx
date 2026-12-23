import { useState } from "react";
import { Button, Modal, Text } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t, type MessageKey } from "@/i18n";
import { CircleCheckIcon, CircleErrorIcon } from "@/icons";
import { useCurrentUser, useMember, useSortedRoles } from "@/stores";
import { riskyPermissions } from "@/stores/actions/rolePolicy";
import { getRoleRisks, removeRiskyPermissions } from "@/stores/actions/roles";
import { guildIconURL } from "@/utils/cdn";
import { Permissions } from "@/utils/permissions";
import { guildAcronym } from "../ordering";
import { permissionLabel } from "../permissionLabels";

type Risks = NonNullable<ReturnType<typeof getRoleRisks>>;

export function RiskList({ mask, enabled = false, title }: { mask: bigint; enabled?: boolean; title: MessageKey }) {
  return <section className={enabled ? "enabled" : undefined}>
    <Text variant="body-sm/medium" color="text-muted">{t(title)}</Text>
    <ul>{riskyPermissions.map((key) => mask & Permissions[key] ? <li key={key}>
      <Text tag="span" variant="body-sm/normal">{key === "MENTION_EVERYONE" ? t("yCpsQw") : permissionLabel(key)}</Text></li> : null)}</ul>
  </section>;
}

function Review({ guild, risks, close }: { guild: Guild; risks: Risks; close: () => void }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const icon = guildIconURL(guild, 128);
  const save = async () => {
    setBusy(true);
    setFailed(false);
    try {
      await removeRiskyPermissions(guild.id, risks.enabled);
      close();
    } catch {
      setFailed(true);
      setBusy(false);
    }
  };
  return <Modal title={t("MatO7M")} size="small" onClose={close} dismissable={!busy} footer={<>
    <Button variant="secondary" disabled={busy} onClick={close}>{t("gWQZvr")}</Button>
    <Button submitting={busy} onClick={() => void save()}>{t("iOSdAW")}</Button>
  </>}>
    <div className="guildRoleReview">
      <div className="guildRoleMark">{icon ? <img src={icon} alt={guild.name} /> : guildAcronym(guild.name)}</div>
      <Text className="guildRoleReviewIntro" variant="body-md/normal" color="text-strong">{t("VyPIeu")}</Text>
      {failed && <Text role="alert" color="text-feedback-critical">{t("4P+Xgt")}</Text>}
      <RiskList mask={risks.enabled} enabled title="0WZKI4" /><RiskList mask={risks.visible & ~risks.enabled} title="Yo5qlq" />
    </div>
  </Modal>;
}

export function RiskyPermissions({ guild, disabled }: { guild: Guild; disabled: boolean }) {
  const me = useCurrentUser();
  useMember(guild.id, me?.id);
  useSortedRoles(guild.id);
  const [review, setReview] = useState<Risks>();
  const risks = getRoleRisks(guild.id);
  if (review && (!risks?.permitted || disabled || review.visible !== risks.visible || review.enabled !== risks.enabled)) {
    setReview(undefined);
  }
  if (!risks) return null;
  const count = riskyPermissions.filter((key) => risks.enabled & Permissions[key]).length;
  return <>
    <button className="guildSettingsRow guildRoleRisk" type="button" disabled={disabled || !risks.permitted || !count}
      onClick={() => setReview(risks)}>
      <span className="guildSettingsMember">
        <Text tag="span" variant="body-md/semibold" color="text-strong">{t("+vaUlM")}</Text>
        <Text tag="span" variant="body-sm/medium">{t("RXAtdO", { numPerms: count })}</Text>
        {!!count && !risks.permitted && <Text tag="span" variant="body-xs/medium" color="text-muted">{t("E5v/a/")}</Text>}
      </span>
      {count ? <CircleErrorIcon size="md" color="var(--status-warning)" aria-label={t("bG7Gu+")} />
        : <CircleCheckIcon size="md" color="var(--status-positive)" aria-label={t("YQix8y")} />}
    </button>
    {review && <Review guild={guild} risks={review} close={() => setReview(undefined)} />}
  </>;
}
