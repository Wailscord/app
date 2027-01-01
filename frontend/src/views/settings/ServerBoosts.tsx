import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button, ContextMenu, Heading, Popout, Spinner, Text, Tooltip, type MenuEntry } from "@/components/common";
import { useDeadline } from "@/components/common/useDeadline";
import type { CurrentUser, Guild } from "@/discord/types";
import { getLocale, t, tx } from "@/i18n";
import { BoostGemIcon, MoreHorizontalIcon, NitroWheelIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { channelPath, navigate } from "@/router";
import { orderedGuildIds } from "@/stores/actions/activityPrivacy";
import { squadRole } from "@/stores/actions/billing";
import { privatePanelSession } from "@/stores/actions/privatePanelSession";
import { useAccountSecurityGeneration } from "@/stores/accountSecurity";
import { getGuild, useGuild, useGuilds } from "@/stores/guild";
import { useLurkingStore } from "@/stores/lurking";
import { useCurrentUser, useUserStore } from "@/stores/user";
import { BoostFAQ, BoostPerksList } from "./BoostInfo";
import { BoostTierTable } from "@/views/guildSpace/boosts/BoostTierTable";
import { BoostPurchase } from "@/views/guildSpace/boosts/Checkout";
import { refreshBoostContext } from "@/views/guildSpace/boosts/actions";
import { boostSlotCanceled } from "@/views/guildSpace/boosts/manageData";
import { openApplyBoosts, openCancelBoost, openUncancelBoost } from "@/views/guildSpace/boosts/manageBoosts";
import { boostLevelName, type BoostSlot } from "@/views/guildSpace/boosts/model";
import { BoostServerPicker } from "@/views/guildSpace/boosts/ServerPicker";
import { useBoostSlots } from "@/views/guildSpace/boosts/slots";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { assetURL } from "@/utils/cdn";
import { BoostFilm } from "./BoostFilm";
import { helpLink } from "./DataUsage";
import { ServerIcon } from "./ServerIcon";
import { loadBoostPlan, boostCooldown, boostCounts, boostPerk, coolingDown, freeIncludedBoosts, pauseLocked, type BoostPlanState } from "./serverBoostData";
import { useSettingsNavigation } from "./navigation";
import { closeSettings } from "./store";
import { hidePersonalInformation, useStreamerMode } from "./streamerMode";
import { StreamerModePanel } from "./StreamerModePanel";
import { Panel } from "./ui";
import "./serverBoosts.css";

const gem = "https://cdn.discordapp.com/assets/content/272d3fa6496aedb9dee76f2d555913bfd56c9e9aacd6de3c18449644d9749657.png";
const faq = "360028038352";
const day = (value: number) => new Date(value).toLocaleDateString(getLocale());
type Purchase = (guild: Guild) => void;

function Gem({ count }: { count?: number }) {
  return <span className="serverBoostGem"><img src={proxied(gem)} alt="" />{count != null && <span>{count}</span>}</span>;
}

function ServerSummary({ guild }: { guild: Guild }) {
  const tier = guild.premium_tier ?? 0;
  return <div className="serverBoostGuild">
    <ServerIcon id={guild.id} size={40} />
    <div><Text variant="heading-sm/semibold" lineClamp={1}>{guild.name}</Text>
      <Text className="serverBoostMeta" variant="body-xs/semibold" color="text-subtle">
        <span><BoostGemIcon size="custom" width={14} height={14} color="var(--guild-boosting-pink)" />{t("pob/cL", { subscriptions: guild.premium_subscription_count ?? 0 })}</span>
        {tier > 0 && <><i className="serverBoostDot" /><span>{boostLevelName(tier)}</span></>}
      </Text>
    </div>
  </div>;
}

function boostActions(slot: BoostSlot, plan: BoostPlanState, cancelable: boolean, now: number): MenuEntry[] {
  const { subscription } = plan;
  const locked = pauseLocked(subscription), cooling = coolingDown(slot, now), pastDue = subscription?.status === 2;
  const canceled = boostSlotCanceled(slot, subscription);
  const entries: MenuEntry[] = [{
    type: "item", id: "apply", label: t(slot.premium_guild_subscription ? "PR0n//" : "+fmEYG"), disabled: locked || cooling,
    subtext: locked ? t("LiLRRT") : cooling ? t("XnB8M0") : undefined, action: () => openApplyBoosts({ slots: [slot] }),
  }];
  if (canceled) entries.push({ type: "item", id: "uncancel", label: t("2glQNp"), disabled: locked || pastDue, action: () => openUncancelBoost(slot.id) });
  else entries.push({
    type: "item", id: "cancel", label: t("twFU3R"), color: "danger", disabled: locked || pastDue || !cancelable,
    subtext: locked ? t("1ywaWL") : pastDue ? t("WnL6DV") : cancelable ? undefined : t("oQ9lOh"), action: () => openCancelBoost(slot),
  });
  return entries;
}

function MoreActions({ label, menu, items }: { label: string; menu: string; items: MenuEntry[] }) {
  return <Popout align="right" renderPopout={({ closePopout }) => <ContextMenu inline aria-label={menu} onClose={closePopout} items={items} />}>
    <Button size="small" variant="icon-only" icon={MoreHorizontalIcon} aria-haspopup="menu" aria-label={label} />
  </Popout>;
}

function AppliedBoost({ slot, guild, plan, cancelable, manage }: { slot: BoostSlot; guild?: Guild; plan: BoostPlanState; cancelable: boolean; manage(): void }) {
  const now = Date.now(), { subscription } = plan;
  const cooldown = coolingDown(slot, now) ? Date.parse(slot.cooldown_ends_at ?? "") : undefined;
  const end = boostSlotCanceled(slot, subscription) ? plan.end : undefined;
  const pending = end != null && (cooldown == null || cooldown >= end);
  const trial = subscription?.trial_ends_at ? Date.parse(subscription.trial_ends_at) : undefined;
  const perk = boostPerk(guild?.premium_tier ?? 0, slot.id);
  const since = slot.premium_guild_subscription && new Date(Number(BigInt(slot.premium_guild_subscription.id) >> 22n) + 1420070400000);
  const items = boostActions(slot, plan, cancelable, now);
  if (pauseLocked(subscription)) items.push({ type: "item", id: "manage-subscription", label: t("obRG6Y"), action: manage });
  return <li className="serverBoostRow"><Gem />
    <Text variant="body-sm/medium" color="text-subtle">
      {pending ? tx("Z4ULRD", { date: new Date(end) }) : <>
        {perk ? tx("/dOAmQ", { perk }) : since && t("lY2Bur", { date: since })}
        {cooldown != null && <><i className="serverBoostDot" /><span className="serverBoostStatus" data-kind="info">{t("YJlswH", { date: day(cooldown) })}</span></>}
        {cooldown == null && trial != null && <><i className="serverBoostDot" /><span className="serverBoostStatus" data-kind="warning">{t("OdPSpk", { date: day(trial) })}</span></>}
      </>}
    </Text>
    <MoreActions label={t("PdRCRg")} menu={t("ogxXGq")} items={items} />
  </li>;
}

function BoostedServer({ guildId, slots, plan, cancelable, manage }: { guildId: string; slots: BoostSlot[]; plan: BoostPlanState; cancelable: boolean; manage(): void }) {
  const guild = useGuild(guildId);
  return <section className="serverBoostCard">
    <header>{guild ? <><ServerSummary guild={guild} />
      <Button variant="secondary" size="small" onClick={() => { closeSettings(); navigate(channelPath(guild.id)); }}>{t("KLOhbO")}</Button>
    </> : <Heading variant="heading-sm/semibold" color="text-default">{t("6Kwwuo")}</Heading>}</header>
    <ul>{slots.map((slot) => <AppliedBoost key={slot.id} slot={slot} guild={guild} plan={plan} cancelable={cancelable} manage={manage} />)}</ul>
  </section>;
}

function Cooldown({ end }: { end: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const { days, hours, minutes } = boostCooldown(end, now);
  return <Text variant="body-sm/medium" color="text-muted">{days > 0 ? t("WUTPDc", { days }) : hours > 0 ? t("c1qodV", { hours, minutes }) : t("2+A3dv", { minutes })}</Text>;
}

function UnusedBoost({ slot, plan, cancelable }: { slot: BoostSlot; plan: BoostPlanState; cancelable: boolean }) {
  const { subscription } = plan;
  const canceled = boostSlotCanceled(slot, subscription), locked = pauseLocked(subscription);
  const end = canceled ? plan.end : undefined;
  const cooldown = Date.parse(slot.cooldown_ends_at ?? "");
  useDeadline(cooldown);
  const subtext = locked ? t("mOWsF1") : undefined;
  const items: MenuEntry[] = canceled
    ? [{ type: "item", id: "uncancel-boost", label: t("2glQNp"), disabled: locked, subtext, action: () => openUncancelBoost(slot.id) }]
    : cancelable ? [{ type: "item", id: "cancel-boost", label: t("twFU3R"), color: "danger", disabled: locked, subtext, action: () => openCancelBoost(slot) }] : [];
  return <li className="serverBoostRow"><Gem />
    {coolingDown(slot, Date.now()) && (end == null || cooldown < end) ? <Cooldown end={cooldown} /> :
      <Text variant="body-sm/medium" color="text-subtle">{end != null ? tx("Z4ULRD", { date: new Date(end) }) : t("2mcafz")}</Text>}
    {items.length > 0 && <MoreActions label={t("UKOtz+")} menu={t("ogxXGq")} items={items} />}
  </li>;
}

function UnusedBoosts({ slots, plan, cancelable, pick }: { slots: BoostSlot[]; plan: BoostPlanState; cancelable: boolean; pick(): void }) {
  if (!slots.length) return null;
  const locked = pauseLocked(plan.subscription);
  const values = { numUnappliedGuildBoostSlots: slots.length };
  const button = <Button size="small" icon={BoostGemIcon} disabled={locked} onClick={pick}>{t("BMx1iy")}</Button>;
  return <section className="serverBoostCard">
    <header><div className="serverBoostGuild"><Gem count={slots.length} />
      <div><Text variant="heading-sm/semibold">{t("BPadnO", values)}</Text><Text variant="body-xs/semibold" color="text-subtle">{t("Kaw82o", values)}</Text></div></div>
      {locked ? <Tooltip text={t("mOWsF1")}><div>{button}</div></Tooltip> : button}
    </header>
    <ul>{slots.map((slot) => <UnusedBoost key={slot.id} slot={slot} plan={plan} cancelable={cancelable} />)}</ul>
  </section>;
}

function ActiveBoosts({ slots, plan, pick, manage }: { slots: BoostSlot[]; plan: BoostPlanState; pick(): void; manage(): void }) {
  const { byGuild, unused, cancelable } = useMemo(() => boostCounts(slots, plan), [slots, plan]);
  if (!byGuild.size && !unused.length) return null;
  return <section className="serverBoostSection">
    <div><Heading variant="heading-sm/semibold">{t("W5rDjW")}</Heading>
      <Text variant="body-sm/normal" color="text-muted">{tx("SpDz1x", { $link: helpLink, helpdeskArticle: faq })}</Text></div>
    {byGuild.size > 0 && <div className="serverBoostCards">{[...byGuild].map(([guildId, applied]) =>
      <BoostedServer key={guildId} guildId={guildId} slots={applied} plan={plan} cancelable={cancelable} manage={manage} />)}</div>}
    <UnusedBoosts slots={unused} plan={plan} cancelable={cancelable} pick={pick} />
  </section>;
}

function NitroBanner({ title, action }: { title: ReactNode; action: ReactNode }) {
  return <section className="serverBoostNitro">{title}{action}</section>;
}

function NitroBoosts({ user, unused, pick }: { user: CurrentUser; unused: number; pick(): void }) {
  const included = <Text className="serverBoostMeta" variant="body-xs/semibold" color="text-subtle"><NitroWheelIcon size="custom" width={14} height={14} />
    <span>{tx("6UAu+f", { count: 2, boostCount: 2, $link: helpLink, helpdeskArticle: faq })}</span></Text>;
  if (user.premium_type !== 2) return <NitroBanner title={<div className="serverBoostGuild"><Gem /><div>
    <Text variant="heading-sm/semibold">{t("Idh1Vs", { count: 2, boostCount: 2 })}</Text>{included}</div></div>}
    action={<Button variant="expressive" size="small" icon={NitroWheelIcon} onClick={openNitroPurchase}>{t("8x0jKT")}</Button>} />;
  if (!unused) return null;
  return <NitroBanner title={<div className="serverBoostGuild"><Gem count={unused} /><div>
    <Text variant="heading-sm/semibold">{t("KewnLu", { count: unused, boostCount: unused })}</Text>{included}</div></div>}
    action={<Button size="small" icon={BoostGemIcon} onClick={pick}>{t("BMx1iy")}</Button>} />;
}

function SuggestedServers({ purchase }: { purchase: Purchase }) {
  useGuilds();
  const guilds = orderedGuildIds().slice(0, 3).flatMap((id) => getGuild(id) ?? []);
  if (!guilds.length) return <section className="serverBoostDiscovery">
    <img src={assetURL("7cd1df4da22b9bff.svg")} alt="" />
    <div><Text variant="body-lg/semibold">{t("ZHNSYf")}</Text><Text variant="body-sm/medium" color="text-muted">{t("kCj5ps")}</Text></div>
    <Button variant="secondary" onClick={() => { closeSettings(); navigate("/discovery/servers"); }}>{t("JFlifp")}</Button>
  </section>;
  return <section className="serverBoostSection">
    <Heading variant="heading-sm/semibold">{t("r90Wgo")}</Heading>
    <div className="serverBoostCards">{guilds.map((guild) => <div key={guild.id} className="serverBoostCard"><header><ServerSummary guild={guild} />
      <Button variant="secondary" size="small" icon={BoostGemIcon} onClick={() => purchase(guild)}>{t("aBHecF")}</Button></header></div>)}</div>
  </section>;
}

function BoostsContent({ user, plan, slots, manage }: { user: CurrentUser; plan: BoostPlanState; slots: BoostSlot[]; manage(): void }) {
  const [picking, setPicking] = useState(false);
  const [guild, setGuild] = useState<Guild>();
  const pick = () => setPicking(true);
  const unused = freeIncludedBoosts(user, plan, slots, Date.now());
  return <>
    <header className="serverBoostHero">
      <div>
        <div><img src={assetURL("263e4cc9043cab70.svg")} alt="" /><Heading variant="heading-xl/medium">{t("hjvcLO")}</Heading></div>
        <Text variant="body-sm/normal" color="text-muted">{tx("TUHyoA", { $link: helpLink, helpdeskArticle: faq })}</Text>
      </div>
      <BoostFilm pick={pick} />
    </header>
    <NitroBoosts user={user} unused={unused} pick={pick} />
    {squadRole(user) === "member" && <Tooltip text={t("5xN/C1", { premiumGroupProductName: t("aFBQ3d") })}>
      <div className="serverBoostUnavailable"><Text variant="body-sm/medium">{t("5nrJDO")}</Text></div></Tooltip>}
    <ActiveBoosts slots={slots} plan={plan} pick={pick} manage={manage} />
    <SuggestedServers purchase={setGuild} />
    <BoostTierTable hideHeading hideTier0 />
    <BoostPerksList />
    <BoostFAQ />
    {picking && <BoostServerPicker onClose={() => setPicking(false)} onSelect={(next) => { setPicking(false); setGuild(next); }} />}
    {guild && <BoostPurchase guildId={guild.id} account={user.id} required={1} onClose={() => setGuild(undefined)}
      onComplete={async () => { await refreshBoostContext(guild.id, user.id); setGuild(undefined); }} />}
  </>;
}

function BoostsPanel({ user }: { user: CurrentUser }) {
  const active = useRef(false);
  useLayoutEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const [session] = useState(() => privatePanelSession(() => active.current));
  const [plan, setPlan] = useState<BoostPlanState | null>();
  const [attempt, setAttempt] = useState(0);
  const { slots, status, error, retry } = useBoostSlots();
  const { navigate: openPage } = useSettingsNavigation();
  useEffect(() => {
    let mounted = true;
    loadBoostPlan(session).then((value) => { if (mounted) setPlan(value); }, () => { if (mounted) setPlan(null); });
    return () => { mounted = false; };
  }, [session, attempt, slots]);
  if (status === "error" || plan === null) return <div className="billingFeedback" role="alert">{error || t("5mlOCW")}
    <Button variant="secondary" size="small" onClick={() => { retry(); setPlan(undefined); setAttempt((n) => n + 1); }}>{t("w3ND8L")}</Button></div>;
  if (!plan || status === "loading" && !slots.length) return <div className="billingFeedback"><Spinner aria-label={t("pfChQr")} /></div>;
  return <BoostsContent user={user} plan={plan} slots={slots} manage={() => openPage("subscriptions")} />;
}

export function ServerBoostsPage() {
  const user = useCurrentUser();
  const hidden = useStreamerMode(hidePersonalInformation);
  const generation = useAccountSecurityGeneration();
  const connected = useLurkingStore((state) => state.connected);
  const auth = useUserStore((state) => state.authSession);
  if (hidden) return <StreamerModePanel />;
  if (!user || !connected || !auth) return <Panel><Spinner aria-label={t("pfChQr")} /></Panel>;
  return <Panel><div className="serverBoosts"><BoostsPanel key={`${user.id}:${generation}`} user={user} /></div></Panel>;
}
