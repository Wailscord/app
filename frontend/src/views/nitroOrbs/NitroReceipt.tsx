import type { ReactNode } from "react";
import { Anchor, Avatar, Button, Modal, Text } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { t, tx } from "@/i18n";
import { OrbsIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { useCurrentUser } from "@/stores/user";
import { displayName, userAvatarURL } from "@/utils";
import { squadSeats } from "@/stores/actions/premiumGroup";
import { nitroPlanTier } from "@/views/billing/planNames";
import { DMNameplate, useDMNameplateEligible } from "@/views/guilds/DMIdentity";
import { isSquadPlan } from "@/views/nitroSubscription/model";
import { StyledName } from "@/views/profile/StyledName";
import { basicSKU, type NitroCheckout } from "./checkout";
import { openOrbsBonus } from "./OrbsBonus";
import { openSquadInvites } from "./SquadInvites";

const classicSKU = "521846918637420545";
const paidLater = 6;
const planOrder = ["978380692553465866", "1024422698568122368", "511651871736201216", "511651876987469824", "511651880837840896",
  "642251038925127690", "944037208325619722", "511651885459963904", "1432523012455792640"];
const creditsArticle = "https://support.discord.com/hc/articles/26362805097623";

export interface NitroReceiptGuild { name: string; join(): void }

function changedPlanText(before: NitroCheckout["plan"], plan: NitroCheckout["plan"], later: boolean): ReactNode {
  const yearly = plan.interval === 2;
  if (planOrder.indexOf(before.id) < planOrder.indexOf(plan.id)) {
    if (plan.sku_id === basicSKU) return t("XEoQ7+");
    if (plan.sku_id === classicSKU) return later ? tx(yearly ? "MHAxpE" : "o6hBiR") : t(yearly ? "YZd5rw" : "knvOVz");
    if (yearly) return tx(later ? "mULxLW" : "M/Lknl", { numFreeGuildSubscriptions: 2 });
    if (plan.interval_count > 1) return t("aaCoW6");
    return later ? tx("A4THYt") : t("f8Dquh");
  }
  if (plan.sku_id === basicSKU) return t("XEoQ7+");
  if (plan.sku_id === classicSKU) return t(before.sku_id === classicSKU ? "nLI1Kr" : "PNX4NM");
  return t(before.interval_count !== 1 ? "qSZZVA" : "RNjcNg");
}

export function nitroReceiptText({ plan, plans, active, sources, paymentSourceId }: NitroCheckout, credits: boolean): ReactNode {
  if (isSquadPlan(plan.id)) return t("pDiwHe", { premiumGroupProductName: t("aFBQ3d"), totalSeats: squadSeats });
  const downgrade = isDowngrade({ plan, plans, active });
  const before = active && plans.find((item) => nitroPlanTier([{ plan_id: item.id }]) && active.items.some((row) => row.plan_id === item.id));
  if (credits && !downgrade) return <>
    <Text variant="body-md/medium" color="interactive-text-default">{t(plan.sku_id === basicSKU ? "L9lcG/" : "UPpbP3")}</Text>
    <Text variant="body-md/medium" color="interactive-text-default">{tx("EoDFuN", { helpCenterLink: creditsArticle, $link: (children, key, url) => <Anchor key={key} href={url}>{children}</Anchor> })}</Text>
  </>;
  const later = sources.find((source) => source.id === paymentSourceId)?.type === paidLater;
  if (before) return changedPlanText(before, plan, later);
  if (later) return tx(plan.sku_id === basicSKU || plan.sku_id === classicSKU ? "o6hBiR" : "A4THYt");
  return t(plan.sku_id === basicSKU ? "AGf/ye" : plan.sku_id === classicSKU ? "knvOVz" : "aTUr3Z");
}

export function isUpgrade({ plan, active }: Pick<NitroCheckout, "plan" | "active">): boolean {
  const before = active?.items.find((item) => nitroPlanTier([item]));
  return !!active && (!before || planOrder.indexOf(before.plan_id) < planOrder.indexOf(plan.id));
}

export function isDowngrade({ plan, active }: Pick<NitroCheckout, "plan" | "plans" | "active">): boolean {
  const before = active?.items.find((item) => nitroPlanTier([item]));
  return !!before && planOrder.indexOf(before.plan_id) > planOrder.indexOf(plan.id);
}

const content = "https://cdn.discordapp.com/assets/content/";
function ReceiptScene() {
  const user = useCurrentUser(), reduced = useReducedMotion(), plated = useDMNameplateEligible(user, true);
  if (!user) return null;
  return <div className="nitroReceiptScene">
    {reduced ? <img alt="" src={proxied(`${content}3ce3d676b7d77ce5184982326720c020ad6ba69d47068473e0096a62472a81d6.png`)} /> :
      <video autoPlay muted loop playsInline aria-hidden src={proxied(`${content}239903eff27463f888314f6f702385c58dc4f6ef0e8e1a999e0c1051d86f2f11.mov`)} />}
    <div className="nitroReceiptMember"><DMNameplate user={user} active={plated} animate />
      <Avatar size={40} src={userAvatarURL(user)} aria-hidden /><StyledName name={displayName(user)} styles={user.display_name_styles} animated /></div>
  </div>;
}

export function NitroReceipt({ checkout, guild, credits, onClose }: { checkout: NitroCheckout; guild?: NitroReceiptGuild; credits: boolean; onClose(): void }) {
  const pending = checkout.sources.find((source) => source.id === checkout.paymentSourceId)?.type === paidLater;
  const changed = !!checkout.active?.items.some((item) => nitroPlanTier([item]));
  const label = t(pending ? "X79Az5" : changed ? "75Wt0E" : "QWljxE");
  const squad = isSquadPlan(checkout.plan.id), downgrade = !squad && isDowngrade(checkout), orbs = checkout.invoice.orbs_reward ?? 0;
  const close = () => {
    onClose();
    if (squad) openSquadInvites(); else if (orbs > 0) openOrbsBonus(orbs);
  };
  return <Modal aria-label={label} onClose={close} className="nitroReceipt">
    <Text tag="h2" variant="nitro-lg" color="text-strong">{label}</Text>
    <ReceiptScene />
    <Text variant="body-md/medium">{nitroReceiptText(checkout, credits)}</Text>
    {orbs > 0 && <Text variant="body-xs/semibold" color="none" className="nitroReceiptOrbs"><OrbsIcon size="xs" aria-hidden />{t("4CTm1R", { orbCount: orbs })}</Text>}
    {guild && !changed && <Text variant="body-md/medium">{tx("6aZ0NR", { guildName: guild.name })}</Text>}
    <Button onClick={() => { close(); if (guild && !squad && !downgrade) guild.join(); }}>{t(squad ? "clIveA" : downgrade ? "QJ9EyM" : guild ? "ta3cXY" : "TkTvBz")}</Button>
  </Modal>;
}
