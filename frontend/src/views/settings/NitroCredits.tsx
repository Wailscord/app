import { useEffect, useState, type ReactNode } from "react";
import { Button, Heading, Spinner, Text } from "@/components/common";
import type { User } from "@/discord/types";
import { t, tx } from "@/i18n";
import { BoostGemIcon, NitroWheelIcon } from "@/icons";
import { api } from "@/stores/actions/messages";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { squadRole } from "@/stores/actions/billing";
import { getRelationship } from "@/stores/relationship";
import { getUser, upsertUser, useCurrentUser, useUser } from "@/stores/user";
import { displayName } from "@/utils/names";
import { boostPlanIds } from "../guildSpace/boosts/policy";
import { nitroPlanTier } from "../billing/planNames";
import { planItem, planName, tierNames, type NitroSubscription, type NitroTier } from "../nitroSubscription/model";
import { planMonths } from "../nitroSubscription/planMonths";
import { openNitroPurchase } from "../nitroOrbs";
import { helpLink } from "./DataUsage";
import { hasFreePremium, onReverseTrial } from "./nitroCreditAccess";
import { creditGroups, creditNote, loadNitroCredits, nextCredits, partialNitro, timeLeft, type CreditGroup, type NitroEntitlement, type PartialNitro } from "./nitroCreditData";
import { SubscriptionHeading } from "./RoleMemberships";
import { LabeledSection } from "./ui";
import "./nitroCredits.css";

type CreditKind = NitroTier | "boost" | "partial";

const creditTiers = { 1: "classic", 2: "nitro", 3: "basic" } as const;

interface CreditRowProps { kind?: CreditKind; title: string; note?: ReactNode; value?: ReactNode; charging?: boolean }

function CreditRow({ kind, title, note, value, charging }: CreditRowProps) {
  const Icon = kind === "boost" ? BoostGemIcon : NitroWheelIcon;
  return <div className="nitroCredit" data-total={!kind || undefined} data-charging={charging || undefined}>
    {kind && <span className="nitroCreditIcon" data-kind={kind} aria-hidden><Icon size="md" color="white" /></span>}
    <div><Heading variant="heading-sm/semibold" color={kind ? "text-strong" : "currentColor"}>{title}</Heading>
      {note && (kind ? <Text variant="body-xs/normal">{note}</Text> : <Text variant="body-sm/normal">{note}</Text>)}</div>
    {value && <Text tag="span" variant={kind ? "body-md/semibold" : "body-sm/semibold"} color="currentColor" className="nitroCreditValue">{value}</Text>}
  </div>;
}

function PartialCredit({ partial, renews, squad }: { partial: PartialNitro; renews?: string; squad: boolean }) {
  const charging = !partial.active && partial.storedHours > 0;
  const stored = charging ? timeLeft(partial.storedHours * 3_600_000) : t("B66Z+f");
  const [now] = useState(Date.now);
  const left = charging ? stored : timeLeft(partial.end - now);
  return <section>
    <SubscriptionHeading title={t("Obre8v")} description={tx("7Zi06b", { $link: helpLink, helpCenterLink: "26362805097623" })} />
    <div className="nitroCredits">
      <CreditRow kind="partial" title={t("DFMPWS")} value={stored} />
      {squad ? <CreditRow title={t("/S02sx")} note={t("OPJNST")} /> : charging ?
        <CreditRow charging title={t("hT6i/0")} value={left} note={renews && tx("0Vwb/l", { activateDate: new Date(renews) })} /> :
        <CreditRow title={t("3G0CTC")} value={left} note={partial.paused ? tx("MMvaIG", { resumeDate: new Date(partial.end) }) : undefined} />}
    </div>
  </section>;
}

function MonthCredit({ group, note }: { group: CreditGroup; note?: string }) {
  const { gifterId, planId, ids } = group;
  const gifter = useUser(gifterId);
  useEffect(() => {
    if (!gifterId || getUser(gifterId)) return;
    api<User>("GET", `/users/${gifterId}`).then((user) => { if (user.id === gifterId) upsertUser(user); }, () => {});
  }, [gifterId]);
  const username = gifter && displayName(gifter, null, getRelationship(gifter.id));
  const detail = username ? note ? t("SDm5sW", { username, detail: note }) : t("Dvld9i", { username }) : note;
  return <CreditRow kind={boostPlanIds[planId] ? "boost" : creditTiers[nitroPlanTier([{ plan_id: planId }]) ?? 2]}
    title={gifterId ? t("ydxNPG") : t("LzobT9", { planName: planName(planId) })} note={detail} value={t("ess/xl", { count: ids.length })} />;
}

function ClassicOffer() {
  return <div className="nitroClassicOffer">
    <Text>{t("VNr4+O")}</Text>
    <Text variant="heading-md/semibold" color="text-strong">{t(tierNames.classic)}</Text>
    <Text variant="body-md/medium">{t("R0GJL2")}</Text>
    <Button variant="secondary" icon={NitroWheelIcon} onClick={openNitroPurchase}>{t("YScQSF")}</Button>
  </div>;
}

const classicMonthly = "511651871736201216";

function StoredMonths({ entitlements, subscription, partial, squad }: { entitlements: readonly NitroEntitlement[]; subscription?: NitroSubscription; partial: PartialNitro; squad: boolean }) {
  const user = useCurrentUser();
  const groups = creditGroups(entitlements);
  const plan = subscription && planItem(subscription);
  const next = nextCredits(entitlements, plan ? planMonths(plan.plan_id) ?? 0 : 0);
  return <LabeledSection label={t("2GKrvn")} description={t("Z5b2Gf")}>
    {groups.length ? <div className="nitroCredits">{groups.map((group) => <MonthCredit key={group.key} group={group}
      note={creditNote({ group, subscription, next, storedHours: partial.storedHours, squad, freePremium: hasFreePremium(user), planName: planName(group.planId) })} />)}</div> :
      <div className="subscriptionsEmpty"><NitroWheelIcon size="md" /><Text color="text-strong">{t("jy/hyj")}</Text></div>}
    {!plan && groups.some((group) => group.planId === classicMonthly) && <ClassicOffer />}
  </LabeledSection>;
}

export function useNitroCredits(session: PrivatePanelSession) {
  const [entitlements, setEntitlements] = useState<NitroEntitlement[]>();
  useEffect(() => {
    let active = true;
    void loadNitroCredits(session).then((rows) => { if (active) setEntitlements(rows); }, () => { if (active) setEntitlements([]); });
    return () => { active = false; };
  }, [session]);
  return entitlements;
}

interface CreditSection { entitlements?: readonly NitroEntitlement[]; subscription?: NitroSubscription }

export function NitroCredit({ entitlements = [], subscription }: CreditSection) {
  const user = useCurrentUser(), partial = partialNitro(entitlements, subscription);
  if (!(partial.active && !onReverseTrial(user)) && !partial.storedHours) return null;
  return <PartialCredit partial={partial} renews={subscription?.current_period_end} squad={!!squadRole(user)} />;
}

export function SubscriptionCredit({ entitlements, subscription }: CreditSection) {
  const user = useCurrentUser();
  if (!entitlements) return <Spinner />;
  return <StoredMonths entitlements={entitlements} subscription={subscription} partial={partialNitro(entitlements, subscription)} squad={!!squadRole(user)} />;
}
