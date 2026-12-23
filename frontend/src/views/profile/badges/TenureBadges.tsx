import { Button, Modal, Text, cx } from "@/components/common";
import { t, tx, type TagHandler } from "@/i18n";
import { proxied } from "@/platform/native";
import { navigate } from "@/router";
import { getCurrentUser, useCurrentUser } from "@/stores/user";
import { openModal } from "@/views/menus/shared";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { tenureBadges, tenureProgress } from "@/views/nitroSubscription/tenure";
import { useUserProfile } from "../profileStore";
import "./tenureBadges.css";

const length = (months: number) => months < 12 ? t("erUSmA", { months }) : t("qOdyDe", { years: months / 12 });

function Badges({ since, member }: { since?: string | null; member: boolean }) {
  const progress = since ? tenureProgress(since) : undefined;
  const upcoming = member && !progress?.earned ? progress?.next : undefined;
  return <ul className="tenureList">{tenureBadges.map((badge) => {
    const earned = progress?.earned === badge, next = upcoming === badge, name = t(badge.name);
    return <li key={badge.id} className={cx("tenureBadge", (earned || next) && "tenureCurrent")}>
      <img src={proxied(`https://discord.com/assets/${badge.asset}`)} alt="" />
      <Text variant="body-md/semibold">{name}</Text>
      <Text variant="body-xs/normal">{length(badge.months)}</Text>
      {earned && since && <Text variant="body-xs/normal" color="text-muted">{t("Hu4jfi", { date: new Date(since) })}</Text>}
      {next && progress?.daysToNext != null && <Text variant="body-xs/normal" color="text-muted">{t("PPL1Il", { days: progress.daysToNext })}</Text>}
    </li>;
  })}</ul>;
}

function TenureModal({ onClose }: { onClose(): void }) {
  const me = useCurrentUser(), member = me?.premium_type === 2;
  const { profile } = useUserProfile(me?.id ?? "", null);
  const learnMore: TagHandler = (children, key) => <button key={key} type="button" className="tenureLink" onClick={() => { onClose(); navigate("/store"); }}>{children}</button>;
  const title = t(member ? "Og62j7" : "RtGeFS");
  return <Modal size="large" className="tenureModal theme-dark" aria-label={title} onClose={onClose}>
    <div className="tenureContent">
      <Text variant="display-md" className="tenureTitle">{title}</Text>
      <Text variant="body-md/medium">{member ? t("IdAP91") : tx("ffatnT", { $link: learnMore })}</Text>
      <Badges since={profile?.premium_since} member={member} />
      {!member && <Button onClick={() => { onClose(); openNitroPurchase(); }}>{t("JST6jl")}</Button>}
    </div>
  </Modal>;
}

export function openTenureBadges() {
  if (getCurrentUser()) openModal((close) => <TenureModal onClose={close} />);
}
