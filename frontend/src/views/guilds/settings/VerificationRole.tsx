import { useEffect, useState } from "react";
import { Button, Modal, NewBadge, Text } from "@/components/common";
import { SearchableSelect } from "@/components/common/Select";
import type { Guild, Role } from "@/discord/types";
import { t } from "@/i18n";
import { loadRoleCounts, useRoleCounts } from "@/stores/actions/roleMembers";
import { verificationCandidate } from "@/stores/actions/rolePolicy";
import { reviewVerificationRole } from "@/stores/actions/verificationRole";
import { useRole, useSortedRoles } from "@/stores/guild";
import { assetURL } from "@/utils/cdn";
import { intToHex } from "@/utils/colors";
import "./verificationRole.css";

type Review = Awaited<ReturnType<typeof reviewVerificationRole>>;

function RoleLabel({ role }: { role: Role }) {
  return <span className="verificationRoleLabel">
    <span aria-hidden style={{ backgroundColor: intToHex(role.color) ?? "var(--primary-300)" }} />
    <Text tag="span" variant="body-sm/medium" lineClamp={1}>{role.name}</Text>
  </span>;
}

function Coverage({ guild, role }: { guild: Guild; role: Role }) {
  const counts = useRoleCounts(guild.id);
  if (!counts || guild.member_count == null) return null;
  const count = counts.get(role.id) ?? 0;
  return <Text variant="body-sm/medium" color="text-muted" role="status">{t("tOznq1", { count })} &middot;{" "}
    <Text variant="body-sm/medium" color="text-feedback-warning" tag="span">{t("sgiPrC", { count: Math.max(guild.member_count - count, 0) })}</Text>
  </Text>;
}

export function VerificationRole({ guild, disabled }: { guild: Guild; disabled: boolean }) {
  const [review, setReview] = useState<Review | null>();
  const [attempt, retry] = useState(0);
  const [editing, setEditing] = useState(false);
  const existing = guild.verification_role_id;
  const assigned = useRole(guild.id, existing ?? "");
  useEffect(() => {
    let active = true;
    void reviewVerificationRole(guild.id, () => active).then((value) => {
      if (active) setReview(value);
    }, () => { if (active) setReview(null); });
    return () => { active = false; };
  }, [guild.id, attempt]);
  useEffect(() => {
    if (existing || editing) void loadRoleCounts(guild.id).catch(() => undefined);
  }, [guild.id, existing, editing]);
  if (!existing && !review?.canSet && !editing) return null;
  return <section className="verificationRoleCard" aria-label={t("whKq+8")}>
    <div className="verificationRoleHeader">
      <img alt="" width={40} height={40} src={assetURL("bd5e5eca11a11a9a.svg")} />
      <div>
        <div className="verificationRoleTitle"><Text variant="heading-sm/semibold" color="text-strong">{t("whKq+8")}</Text>
          {!existing && <NewBadge />}</div>
        <Text variant="body-xs/medium">{t("BDy2Gn")}</Text>
      </div>
      {review === null ? <Button size="small" variant="secondary" disabled={disabled}
        onClick={() => { setReview(undefined); retry(attempt + 1); }}>{t("hxmQ/e")}</Button> :
        <Button size="small" variant={existing ? "secondary" : undefined} disabled={disabled || !review}
          onClick={() => setEditing(true)}>{t(existing ? "bt75uw" : "mio/Xf")}</Button>}
    </div>
    {assigned && <div className="verificationRoleDetails">
      <Text variant="body-sm/medium" color="text-muted">{t("ExCYMX")}</Text>
      <RoleLabel role={assigned} />
      <Coverage guild={guild} role={assigned} />
    </div>}
    {editing && review && <RolePicker guild={guild} review={review} close={() => setEditing(false)} />}
  </section>;
}

function RolePicker({ guild, review, close }: { guild: Guild; review: Review; close: () => void }) {
  const roles = useSortedRoles(guild.id);
  const current = guild.verification_role_id ?? null;
  const [previous] = useState(current);
  const [selected, setSelected] = useState(previous);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const role = roles.find((r) => r.id === selected);
  const stale = current !== previous || (selected !== null && selected !== previous && (!role || !verificationCandidate(guild.id, role)));
  function change(id: string | null) {
    setSelected(id);
    setFailed(false);
  }
  async function save() {
    if (busy || stale || selected === previous || (selected && !role)) return;
    setBusy(true);
    try { await review.save(previous, role ?? null); close(); }
    catch { setBusy(false); setFailed(true); }
  }
  return <Modal title={t("QyDF/z")} subtitle={t(review.canSet ? "fL2RF3" : "orCDxP")} size="small" className="verificationRolePicker"
    dismissable={!busy} onClose={close} footer={<>
      <Button variant="secondary" disabled={busy} onClick={close}>{t("ETE/oC")}</Button>
      <Button submitting={busy} disabled={stale || selected === previous} onClick={() => void save()}>{t("R3BPH+")}</Button>
    </>}>
    <SearchableSelect label={t("bIOx+G")} text={role?.name ?? t(selected ? "dRcLA2" : "bIOx+G")} value={selected ?? ""}
      disabled={busy || current !== previous} onChange={change} onClear={() => change(null)} maxVisibleItems={6}
      options={(query) => {
        const term = query.trim().toLowerCase();
        return roles.filter((r) => (review.canSet ? verificationCandidate(guild.id, r) : r.id === previous) && r.name.toLowerCase().includes(term))
          .map((r) => ({ value: r.id, label: <RoleLabel role={r} /> }));
      }} />
    {role && <Coverage guild={guild} role={role} />}
    {(failed || (stale && !busy)) && <Text variant="body-xs/normal" color="text-feedback-critical" role="alert">{t("iLdiqY")}</Text>}
  </Modal>;
}
