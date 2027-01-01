import { useEffect, useRef, useState, type ReactNode } from "react";
import { Anchor, Button, Modal, Spinner, Text } from "@/components/common";
import { IllustratedModal } from "@/components/common/IllustratedModal";
import { RiveArtwork } from "@/components/common/RiveArtwork";
import { Stepper } from "@/components/common/Stepper";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import type { Guild } from "@/discord/types";
import { BoostTier1Icon, BoostTier2Icon, BoostTier3Icon, BoostGemIcon, DoubleChevronSmallRightIcon, CircleErrorIcon } from "@/icons";
import { t, tx } from "@/i18n";
import { proxied } from "@/platform/native";
import { DiscordAPIError } from "@/stores/actions/messages";
import { getGuild, useGuild } from "@/stores/guild";
import { guildSpaceEntry, loadGuildSpacePowerups, useGuildSpaceStore } from "@/stores/guildSpace";
import { getCurrentUserId, useCurrentUser } from "@/stores/user";
import { assetURL } from "@/utils/cdn";
import { billingError, billingMoney, billingSessionId, planRate, externalSubscription } from "@/views/billing/data";
import { InvoiceRows, renewalRows } from "@/views/billing/invoiceItems";
import { openModal } from "@/views/menus/shared";
import { BoostActivated } from "./BoostActivated";
import { applyBoosts, boostSlotCanceled, changeBoost, loadBoostManagement, pausedByCredits, previewBoostCancellation, type BoostCancellation, type BoostManagement } from "./manageData";
import { availableBoostSlots, boostLevelAfter, boostLevelName, type BoostSlot } from "./model";
import { BoostGuildIcon, BoostServerPicker } from "./ServerPicker";
import { useBoostSlots } from "./slots";
import "./manage.css";

const boostArt = "https://cdn.discordapp.com/assets/content/4e02ee0451e556464805350795ce905d3f1fae8d476d249189c0d236fd312029.riv";
const transferArt = "https://cdn.discordapp.com/assets/content/c39bf3f555b9b18a22b715961fa73700c4979bbcd634fc3f12d40d0603a53b66.svg";
const levelIcons = [BoostGemIcon, BoostTier1Icon, BoostTier2Icon, BoostTier3Icon];

function useAccountGuard(account: string, close: () => void) {
  const current = useCurrentUser()?.id;
  useEffect(() => { if (current !== account) close(); }, [current, account, close]);
  return current === account;
}

function useManagement(account: string, enabled = true) {
  const [manage, setManage] = useState<BoostManagement>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    setError("");
    loadBoostManagement(account).then((value) => { if (active) setManage(value); }, (reason) => { if (active) setError(billingError(reason)); });
    return () => { active = false; };
  }, [account, attempt, enabled]);
  return { manage, error, retry: () => setAttempt((n) => n + 1) };
}

function Failure({ children, onRetry }: { children: ReactNode; onRetry?: () => void }) {
  return <div role="alert" className="boostError">{children}{onRetry && <Button size="small" variant="secondary" onClick={onRetry}>{t("w3ND8L")}</Button>}</div>;
}

function LevelPill({ level }: { level: number }) {
  const Icon = levelIcons[level] ?? BoostGemIcon;
  return <span className="boostLevelPill"><Icon width={16} height={16} aria-hidden />{boostLevelName(level)}</span>;
}

function ServerCard({ guild, change, highlighted }: { guild: Guild; change: number; highlighted?: boolean }) {
  useGuildSpaceStore((state) => state.v);
  const entry = guildSpaceEntry(guild.id);
  useEffect(() => { if (guildSpaceEntry(guild.id).powerupStatus === "idle") void loadGuildSpacePowerups(guild.id).catch(() => undefined); }, [guild.id]);
  const level = guild.premium_tier ?? 0;
  const next = boostLevelAfter(guild, entry.powerupEntitlements, change);
  return <div className="boostServerCard" data-highlighted={highlighted}>
    <BoostGuildIcon guild={guild} size={50} />
    <div><Text variant="body-md/semibold" color="text-strong">{guild.name}</Text>
      <div className="boostServerLevels"><LevelPill level={level} />
        {next !== level && <><DoubleChevronSmallRightIcon width={16} height={16} color={next > level ? "var(--green-360)" : "var(--icon-feedback-critical)"} aria-hidden /><LevelPill level={next} /></>}
      </div></div>
  </div>;
}

function Unused({ slots, count, onCount, onNext, onClose }: { slots: readonly BoostSlot[]; count: number; onCount(count: number): void; onNext(): void; onClose(): void }) {
  return <Modal title={t("9FFrrT")} onClose={onClose} footer={<>
    <Button variant="secondary" onClick={onClose}>{t("1BPTsK")}</Button><Button onClick={onNext}>{t("/uwYda")}</Button>
  </>}>
    <Text variant="body-md/normal">{t("x5qw5U")}</Text>
    <div className="boostQuantity"><Stepper aria-label={t("Vl8TC+")} value={count} min={1} max={slots.length} onChange={onCount} />
      <Text variant="body-md/normal">{t("Vl8TC+")}</Text></div>
  </Modal>;
}

function cooldown(error: unknown) {
  if (!(error instanceof DiscordAPIError) || error.status !== 429 || !error.body.retry_after) return;
  const total = Math.floor(error.body.retry_after / 60), days = Math.floor(total / 1440), hours = Math.floor(total / 60) % 24, minutes = total % 60;
  return days ? tx("iXc/Ib", { days, hours }) : hours ? tx("WW9P57", { hours, minutes }) : tx("I7rYev", { minutes: Math.max(1, minutes) });
}

function Confirm({ target, slots, account, onClose, onDone }: { target: Guild; slots: readonly BoostSlot[]; account: string; onClose(): void; onDone(): void }) {
  const [session] = useState(billingSessionId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ReactNode>();
  const removed = useRef(new Set<string>());
  const reduced = useReducedMotion();
  const { manage } = useManagement(account);
  const count = slots.length;
  const transfer = slots[0]?.premium_guild_subscription != null;
  const sources = new Map<string, number>();
  for (const { premium_guild_subscription: applied } of slots) if (applied) sources.set(applied.guild_id, (sources.get(applied.guild_id) ?? 0) + 1);
  const [losing] = useState(() => [...sources].flatMap(([id, boosts]) => { const guild = getGuild(id); return guild ? [{ guild, boosts }] : []; }));
  const canceled = slots.filter((slot) => boostSlotCanceled(slot, manage?.subscription)).length;
  async function confirm() {
    if (busy) return;
    setBusy(true); setError(undefined);
    try { await applyBoosts(account, session, target.id, slots, removed.current); onDone(); }
    catch (reason) { setError(cooldown(reason) ?? billingError(reason)); setBusy(false); }
  }
  return <IllustratedModal title={t(transfer ? "PR0n//" : "7KP/fI")} onClose={onClose} dismissable={!busy} className="boostApply"
    graphic={transfer ? proxied(transferArt) : <RiveArtwork src={boostArt} artboard="Boost Server" stateMachine="State Machine 1" reducedMotion={reduced} decorative />}
    subtitle={transfer ? t("SSA2lu", { slotCount: count, guildCount: losing.length }) : t("yTlZV0")}
    footer={<Button submitting={busy} onClick={() => void confirm()}>{transfer ? t("PR0n//") : t("ZU5x5w", { slotCount: count })}</Button>}>
    <div className="boostApplyBody">
      {transfer && <><Text variant="body-xs/semibold">{t("5zQYEz", { guildCount: losing.length })}</Text>
        {losing.map(({ guild, boosts }) => <ServerCard key={guild.id} guild={guild} change={-boosts} />)}
        <Text variant="body-xs/normal">{t("ct6oxD", { slotCount: count })}</Text></>}
      <ServerCard guild={target} change={count} highlighted={transfer} />
      {!transfer && <Text variant="body-md/normal">{t("KPnDlu", { days: 7, slotCount: count })}</Text>}
      {canceled > 0 && manage && <div className="boostPendingCancel"><CircleErrorIcon width={20} height={20} aria-hidden />
        <Text variant="body-md/normal">{tx("SFpsCH", { canceledCount: canceled, date: new Date(manage.subscription.current_period_end) })}</Text></div>}
      {error && <Text role="alert" variant="body-sm/semibold" color="text-feedback-critical">{error}</Text>}
    </div>
  </IllustratedModal>;
}

function ApplyBoosts({ slots: given, guildId, account, onDone, close }: { slots?: BoostSlot[]; guildId?: string; account: string; onDone?(): void; close(): void }) {
  const active = useAccountGuard(account, close);
  const inventory = useBoostSlots();
  const [slots, setSlots] = useState(given);
  const [count, setCount] = useState(1);
  const [selected, setSelected] = useState(guildId);
  const [moved, setMoved] = useState(false);
  const target = useGuild(selected);
  if (!active) return null;
  if (!slots) {
    const free = availableBoostSlots(inventory.slots);
    if (free.length) return <Unused slots={free} count={Math.min(count, free.length)} onCount={setCount} onNext={() => setSlots(free.slice(0, count))} onClose={close} />;
    return <Modal title={t("9FFrrT")} onClose={close}>
      {inventory.status === "loading" ? <Spinner aria-label={t("pfChQr")} /> : <Failure onRetry={inventory.retry}>{inventory.error || t("5mlOCW")}</Failure>}
    </Modal>;
  }
  const transfer = slots[0]?.premium_guild_subscription != null;
  if (moved) return <BoostActivated guild={target} count={slots.length} transfer={transfer} onClose={() => { close(); onDone?.(); }} />;
  if (!target) return <BoostServerPicker onClose={close} onSelect={(guild) => setSelected(guild.id)} transfer={transfer}
    selectedGuildIds={slots.flatMap((slot) => slot.premium_guild_subscription?.guild_id ?? [])} />;
  return <Confirm target={target} slots={slots} account={account} onClose={close} onDone={() => setMoved(true)} />;
}

const cancelLink = (children: ReactNode, key: string, url?: string) => <Anchor key={key} href={url}>{children}</Anchor>;
function cancelQuestion({ subscription, paused, end }: BoostManagement, inventory: boolean) {
  const gateway = subscription.payment_gateway;
  if (externalSubscription(gateway)) return tx("HbpFLg", { $link: cancelLink, paymentGatewayName: gateway === 4 ? "Google" : gateway === 6 ? "Apple Partner" : "Apple",
    subscriptionManagementLink: gateway === 4 ? "https://play.google.com/store/account/subscriptions" : "https://support.apple.com/HT202039" });
  if (paused) return tx("Hzqe6y", { expirationDate: end });
  return tx(inventory ? "gXSnul" : "otHdfR", { endDate: end });
}

function CancelReview({ manage, slot, onBack, onDone, close }: { manage: BoostManagement; slot: BoostSlot; onBack(): void; onDone(): void; close(): void }) {
  const [quote, setQuote] = useState<BoostCancellation>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [progress] = useState<{ done?: boolean }>({});
  useEffect(() => {
    let active = true;
    setError("");
    previewBoostCancellation(manage).then((value) => { if (active) setQuote(value); }, (reason) => { if (active) setError(billingError(reason)); });
    return () => { active = false; };
  }, [manage, attempt]);
  async function cancel() {
    if (busy) return;
    setBusy(true); setError("");
    try { await changeBoost(manage, slot.id, "cancel", progress); onDone(); }
    catch { setError(t("5mlOCW")); setBusy(false); }
  }
  const rows = quote && renewalRows(quote.renewal, manage.plans);
  return <Modal title={t("CRwE7n")} onClose={close} dismissable={!busy} footer={quote && <>
    <Button variant="secondary" disabled={busy} onClick={onBack}>{t("13/7kX")}</Button>
    <Button variant="danger" submitting={busy} onClick={() => void cancel()}>{t("/AS/gM")}</Button>
  </>}>
    <div className="boostManageBody">
      {error && <Failure onRetry={quote ? undefined : () => setAttempt(attempt + 1)}>{error}</Failure>}
      {quote ? <>
        {manage.paused ? tx("eb0xgS", { expirationDate: manage.end }) : tx("0W23cu", { endDate: new Date(quote.renewal.subscription_period_start) })}
        <h3>{t("iqhIp4")}</h3>
        <InvoiceRows className="boostCanceledRow" rows={[{ id: "canceled", label: tx("Vg+LRr", { subscriptionCount: 1 }),
          value: planRate(quote.plan, billingMoney(quote.change, manage.subscription.currency)) }]} />
        {!!rows?.length && <InvoiceRows className="boostRenewalRows" rows={rows} />}
      </> : !error && <Spinner aria-label={t("pfChQr")} />}
    </div>
  </Modal>;
}

function CancelBoost({ slot, account, close }: { slot: BoostSlot; account: string; close(): void }) {
  const active = useAccountGuard(account, close);
  const { manage, error, retry } = useManagement(account);
  const [step, setStep] = useState<"ask" | "review" | "done">("ask");
  if (!active) return null;
  if (!manage) return <Modal title={t("CRwE7n")} onClose={close}>{error ? <Failure onRetry={retry}>{error}</Failure> : <Spinner aria-label={t("pfChQr")} />}</Modal>;
  if (step === "review") return <CancelReview manage={manage} slot={slot} close={close} onBack={() => setStep("ask")} onDone={() => setStep("done")} />;
  if (step === "done") return <Modal size="small" title={t("fZzV/B")} onClose={close} footer={<Button onClick={close}>{t("BddRzS")}</Button>}>
    <div className="boostManageBody">{tx("H+z0ns", { endDate: manage.end })}</div>
  </Modal>;
  const inventory = slot.premium_guild_subscription == null;
  return <Modal size="small" title={t(inventory ? "iIoSd6" : "Skzv0u")} onClose={close} footer={externalSubscription(manage.subscription.payment_gateway) ? undefined : <>
    <Button variant="secondary" onClick={close}>{t("ETE/oC")}</Button><Button onClick={() => setStep("review")}>{t("PDTjLN")}</Button>
  </>}><div className="boostManageBody">{cancelQuestion(manage, inventory)}</div></Modal>;
}

function UncancelBoost({ slotId, account, close }: { slotId: string; account: string; close(): void }) {
  const active = useAccountGuard(account, close);
  const { manage, error: failure, retry } = useManagement(account);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [progress] = useState<{ done?: boolean }>({});
  if (!active) return null;
  async function uncancel() {
    if (!manage || busy) return;
    setBusy(true); setError("");
    try { await changeBoost(manage, slotId, "uncancel", progress); setSaved(true); }
    catch (reason) { setError(t(pausedByCredits(reason) ? "dq4vq7" : "5mlOCW")); }
    finally { setBusy(false); }
  }
  if (saved) return <Modal size="small" title={t("H9QUAB")} onClose={close} footer={<Button onClick={close}>{t("BddRzS")}</Button>}>
    <div className="boostManageBody"><img className="boostSavedArt" src={assetURL("d5c03099c5d632e3.svg")} alt="" />{t("G27uHe")}</div>
  </Modal>;
  return <Modal size="small" title={t("l52ih2")} onClose={close} dismissable={!busy} footer={<>
    <Button variant="secondary" disabled={busy} onClick={close}>{t("oEAioF")}</Button>
    <Button submitting={busy} disabled={!manage} onClick={() => void uncancel()}>{t("etZP4B")}</Button>
  </>}><div className="boostManageBody">
    {error && <Failure>{error}</Failure>}
    {manage ? t("DY2CXs") : failure ? <Failure onRetry={retry}>{failure}</Failure> : <Spinner aria-label={t("pfChQr")} />}
  </div></Modal>;
}

export function openApplyBoosts({ slots, guildId, onDone }: { slots?: BoostSlot[]; guildId?: string; onDone?(): void } = {}) {
  const account = getCurrentUserId();
  if (account) openModal((close) => <ApplyBoosts account={account} slots={slots} guildId={guildId} onDone={onDone} close={close} />);
}
export function openCancelBoost(slot: BoostSlot) {
  const account = getCurrentUserId();
  if (account) openModal((close) => <CancelBoost account={account} slot={slot} close={close} />);
}
export function openUncancelBoost(slotId: string) {
  const account = getCurrentUserId();
  if (account) openModal((close) => <UncancelBoost account={account} slotId={slotId} close={close} />);
}
