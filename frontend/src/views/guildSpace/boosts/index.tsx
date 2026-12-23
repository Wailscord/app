import { useEffect, useLayoutEffect, useState } from "react";
import { Anchor, Button, Modal, Spinner, Text, TextInput } from "@/components/common";
import { BadgeIcon, BoostGemIcon, BoostGemSlashIcon, FileUpIcon, LinkIcon, PaintPaletteIcon, TagIcon } from "@/icons";
import { getLocale, t, tx } from "@/i18n";
import { proxied } from "@/platform/native";
import { useCurrentUser, useGuild } from "@/stores";
import { useAccess } from "@/stores/channelAccess";
import { guildSpaceEntry, loadGuildSpacePowerups, useGuildSpaceStore, type GuildSpacePowerup } from "@/stores/guildSpace";
import { can } from "@/stores/permission";
import { getCurrentUserId } from "@/stores/user";
import { Permissions } from "@/utils/permissions";
import { billingAccess, billingError } from "@/views/billing/data";
import { openGuildSettings } from "@/views/guilds/settings";
import { openModal } from "@/views/menus/shared";
import { BoostsRequired, refreshBoostContext, togglePowerup } from "./actions";
import { BoostPurchase } from "./Checkout";
import { PowerupConfiguration } from "./Configure";
import { LevelArtwork } from "./LevelArtwork";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { availableForPowerup, boostActivation, boostBalance, boostBlocker, boostLevelName, boostSKUs, configurablePowerup, type BoostBalance } from "./model";
import "./boosts.css";

export function PowerupImage({ powerup, animate = true }: { powerup: GuildSpacePowerup; animate?: boolean }) {
  const reduced = useReducedMotion();
  if (powerup.skuId === boostSKUs.levels[0]) return <LevelArtwork level={1} reducedMotion={reduced} />;
  if (powerup.skuId === boostSKUs.levels[1]) return <LevelArtwork level={2} reducedMotion={reduced} />;
  if (powerup.skuId === boostSKUs.levels[2]) return <LevelArtwork level={3} reducedMotion={reduced} />;
  const src = reduced || !animate ? powerup.staticImageUrl : powerup.animatedImageUrl ?? powerup.staticImageUrl;
  if (src) return <img className="boostPowerupImage" src={proxied(src) ?? src} alt="" />;
  const Icon = powerup.skuId === boostSKUs.tag ? TagIcon : powerup.skuId === boostSKUs.vanity ? LinkIcon :
    powerup.skuId === boostSKUs.uploads ? FileUpIcon : powerup.skuId === boostSKUs.roleStyles || powerup.skuId === boostSKUs.theme ? PaintPaletteIcon :
    boostSKUs.badgePacks.some((id) => id === powerup.skuId) ? BadgeIcon : BoostGemIcon;
  return <Icon width={56} height={56} color="var(--guild-boosting-pink)" aria-hidden />;
}
export function LevelFeatures({ powerup }: { powerup: GuildSpacePowerup }) {
  const features = powerup.features;
  if (!features) return null;
  const labels: Record<string, string> = {
    VIDEO_QUALITY_1080_60FPS: t("y4ft4D"), AUDIO_BITRATE_128_KBPS: t("zoT1ZE", { bitrate: 128 }),
    AUDIO_BITRATE_256_KBPS: t("zoT1ZE", { bitrate: 256 }), AUDIO_BITRATE_384_KBPS: t("zoT1ZE", { bitrate: 384 }),
    INVITE_SPLASH: t("Qwlpov"), ANIMATED_ICON: t("PbAyub"), ROLE_ICONS: t("6PV6Qc"),
    MAX_FILE_SIZE_50_MB: t("aFRl53", { uploadSizeLimit: t("M6qV8j") }), BANNER: t("1a5rjl"), ANIMATED_BANNER: t("1+Vmh9"),
    VANITY_URL: t("5XZKy/"), MAX_FILE_SIZE_100_MB: t("aFRl53", { uploadSizeLimit: t("yMOW8D") }),
  };
  return <div className="boostFeatures">
    <p>{t("NXvV0+", { totalEmojis: features.total_emoji_slots, additionalEmojis: features.additional_emoji_slots })}</p>
    <p>{t("ZEvvPz", { totalStickers: features.total_sticker_slots, additionalStickers: features.additional_sticker_slots })}</p>
    <p>{t("s9u/E7", { totalSoundboards: features.total_sound_slots, additionalSoundboards: features.additional_sound_slots })}</p>
    {features.features.filter((feature) => labels[feature]).map((feature) => <p key={feature}>{labels[feature]}</p>)}
  </div>;
}
const shortDate = (date: string) => new Intl.DateTimeFormat(getLocale(), { dateStyle: "medium" }).format(new Date(date));

function VanityPreview() {
  const [code, setCode] = useState("");
  return <div className="boostVanity">
    <div aria-hidden><LinkIcon size="sm" color="var(--icon-muted)" /><Text tag="span" color="text-muted">discord.gg/<Text tag="span" color="text-link">{code || "wumpus"}</Text></Text></div>
    <TextInput aria-label={t("5XZKy/")} value={code} maxLength={25} placeholder="wumpus" onChange={(value) => setCode(value.replaceAll(/[^\w-]/g, ""))} />
    <Text variant="body-xs/normal" color="text-muted">{t("u5iNbz")}</Text>
  </div>;
}
function PowerupDetails({ powerup, active, level, balance }: { powerup: GuildSpacePowerup; active: boolean; level: string; balance?: BoostBalance }) {
  const removal = active && powerup.storeRemovalDate ? shortDate(powerup.storeRemovalDate) : undefined;
  return <>
    {removal && <p>{tx("jd8fki", { startDate: removal, endDate: removal, perkName: powerup.title, boostCount: powerup.cost })}</p>}
    {powerup.skuId === boostSKUs.vanity && <>
      <VanityPreview />
      <p>{t("NAFGkH", { level })}</p>
      <p>{tx("fXE30d", { helpDeskArticle: "https://support.discord.com/hc/articles/115001542132", $link: (children, key, url) => <Anchor key={key} href={url}>{children}</Anchor> })}</p>
    </>}
    {balance && <dl className="boostBalance"><dt>{t("BdRXZA")}</dt><dd>{balance.available}</dd><dt>{t("xvgIVG")}</dt><dd>{balance.spent}</dd><dt>{t("/F7Z2y")}</dt><dd>{balance.total}</dd></dl>}
  </>;
}
function PowerupDescription({ powerup }: { powerup: GuildSpacePowerup }) {
  return <><PowerupImage powerup={powerup} />
    <p className="boostCost"><BoostGemIcon size="sm" />{powerup.type === "level" ?
      t("pob/cL", { subscriptions: [2, 7, 14][boostSKUs.levels.findIndex((id) => id === powerup.skuId)] ?? 0 }) : t("gDsyB9", { numSubscriptions: powerup.cost })}</p>
    {powerup.type === "level" ? <LevelFeatures powerup={powerup} /> : <p>{powerup.description}</p>}
    {!!powerup.deactivationCooldownPeriodDays && powerup.deactivationCooldownPeriodDays > 0 && <p className="boostNotice">{t("GMhQcE", { cooldownDays: powerup.deactivationCooldownPeriodDays })}</p>}
    {powerup.storeRemovalDate && <p className="boostNotice">{t("6e2ry1", { dateString: shortDate(powerup.storeRemovalDate) })}</p>}
  </>;
}
function BoostCatalog({ guildId, onSelect }: { guildId: string; onSelect: (id: string) => void }) {
  const entry = guildSpaceEntry(guildId);
  return <>{(["level", "perk"] as const).map((type) => <section key={type}><h3>{t(type === "level" ? "TXY/b0" : "TV3Vm8")}</h3>
    <div className="boostCatalog">{Array.from(entry.powerups.values()).filter((powerup) => powerup.type === type).map((powerup) => <div key={powerup.skuId} className="boostCatalogCard" onClick={() => onSelect(powerup.skuId)}>
      <PowerupImage powerup={powerup} /><button type="button" className="boostCatalogSelect" onClick={(event) => { event.stopPropagation(); onSelect(powerup.skuId); }}>
        <strong>{powerup.title}</strong><span className="boostCost"><BoostGemIcon size="sm" />{powerup.cost}</span>
      </button>
    </div>)}</div>
  </section>)}</>;
}

export function useServerCatalog(guildId: string) {
  useGuildSpaceStore((s) => s.v);
  const entry = guildSpaceEntry(guildId);
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let active = true;
    setLoaded(false);
    const finish = () => { if (active) setLoaded(true); };
    loadGuildSpacePowerups(guildId).then(finish, finish);
    return () => { active = false; };
  }, [guildId, attempt]);
  const pending = !loaded || entry.powerupStatus === "idle" || entry.powerupStatus === "loading";
  const ready = loaded && entry.powerupStatus === "success";
  return { entry, pending, ready, retry: () => setAttempt((n) => n + 1) };
}

function useBoostCatalog(guildId: string, account: string, fromCatalog: boolean) {
  const [loaded, setLoaded] = useState(fromCatalog);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (fromCatalog && !attempt) return;
    let active = true;
    setLoaded(false); setError("");
    refreshBoostContext(guildId, account).then(() => { if (active) setLoaded(true); }, (error) => { if (active) { setLoaded(true); setError(billingError(error)); } });
    return () => { active = false; };
  }, [guildId, account, attempt, fromCatalog]);
  return { loaded, error, retry: () => setAttempt((attempt) => attempt + 1) };
}

async function completePowerupBoostPurchase(guildId: string, account: string, admin: boolean, powerup: GuildSpacePowerup | undefined): Promise<"contributed" | "success" | "pending" | BoostsRequired> {
  if (!admin) { await refreshBoostContext(guildId, account); return "contributed"; }
  if (!powerup) throw new Error(t("ZF3EfP"));
  try { return await togglePowerup(guildId, account, powerup.skuId, true) ? "success" : "pending"; }
  catch (error) { if (error instanceof BoostsRequired) return error; throw error; }
}

function blockerMessage(blocker: ReturnType<typeof boostBlocker>, items: ReadonlyMap<string, GuildSpacePowerup>) {
  if (!blocker) return;
  if (blocker.kind === "included") return t("WRRYUT", { perkName: items.get(boostSKUs.levels[2])?.title ?? t("BfF6ED") });
  const skuId = blocker.skuId ?? "";
  return t(blocker.kind === "dependency" ? "1B8AZr" : "vCEBiS", { perk: items.get(skuId)?.title ?? skuId });
}

interface BoostDialogProps {
  guildId: string;
  account: string;
  initialSkuId: string | null;
  onClose: () => void;
  onReady?: () => void;
  fromCatalog?: boolean;
}

export function PowerupToggleLabel({ active, cost }: { active: boolean; cost: number }) {
  const Icon = active ? BoostGemSlashIcon : BoostGemIcon;
  return <span className="boostToggleLabel">{tx(active ? "uzQpQd" : "ad2Mfj", { boostCount: cost, dotHook: (_children, key) => <span key={key} aria-hidden>{"\u2022"}</span>,
    boostIconHook: (_children, key) => <Icon key={key} size="sm" aria-hidden /> })}</span>;
}

export function BoostDialog({ guildId, account, initialSkuId, onClose, onReady, fromCatalog = false }: BoostDialogProps) {
  const currentAccount = useCurrentUser()?.id;
  const guild = useGuild(guildId);
  const admin = useAccess(() => guild != null && can(Permissions.ADMINISTRATOR, guild));
  useGuildSpaceStore((state) => state.v);
  const entry = guildSpaceEntry(guildId);
  const [skuId, setSkuId] = useState(initialSkuId);
  const [stage, setStage] = useState<"detail" | "deactivate" | "success" | "pending" | "purchase" | "configure">("detail");
  const [required, setRequired] = useState(0);
  const [desired, setDesired] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { loaded, error: loadError, retry } = useBoostCatalog(guildId, account, fromCatalog);
  const displayError = error || loadError;
  useLayoutEffect(() => { onReady?.(); }, [onReady]);
  useEffect(() => { if (currentAccount !== account || !guild) onClose(); }, [currentAccount, account, guild, onClose]);
  if (!guild) return <Modal title={t("hjvcLO")} onClose={onClose}><p role="alert">{t("RW4lJz")}</p></Modal>;
  const powerup = skuId ? entry.powerups.get(skuId) : undefined;
  const activation = powerup ? boostActivation(guild, powerup.skuId, entry.powerupEntitlements) : "inactive";
  const blocker = powerup ? boostBlocker(guild, powerup, entry.powerupEntitlements) : null;
  const reason = blockerMessage(blocker, entry.powerups);
  const toggle = async (enabled: boolean) => {
    if (!powerup || busy) return;
    setBusy(true); setError(""); setDesired(enabled);
    try { setStage(await togglePowerup(guildId, account, powerup.skuId, enabled) ? enabled ? "success" : "detail" : "pending"); }
    catch (error) { if (error instanceof BoostsRequired) { setRequired(error.count); setStage("purchase"); } else setError(billingError(error)); }
    finally { setBusy(false); }
  };
  const verifyPowerup = async () => {
    if (!powerup || busy) return;
    setBusy(true); setError("");
    try {
      await refreshBoostContext(guildId, account);
      const current = billingAccess(guildId, account);
      if (desired === (boostActivation(current, powerup.skuId, guildSpaceEntry(guildId).powerupEntitlements) !== "inactive")) setStage(desired ? "success" : "detail");
    } catch (error) { setError(billingError(error)); } finally { setBusy(false); }
  };
  const configure = () => {
    const kind = powerup && configurablePowerup(powerup.skuId);
    if (kind === "theme") setStage("configure");
    else if (kind) { onClose(); openGuildSettings(guildId, kind === "vanity" ? "boost-perks-vanity" : kind); }
  };
  const close = () => { if (!busy) onClose(); };
  if (stage === "configure" && powerup) return <PowerupConfiguration guildId={guildId} account={account} powerup={powerup} onClose={() => setStage("detail")} />;
  if (stage === "purchase") return <BoostPurchase quiet={admin} guildId={guildId} account={account} required={required} onClose={() => setStage("detail")}
    onComplete={async () => {
      const result = await completePowerupBoostPurchase(guildId, account, admin, powerup);
      if (result === "contributed") return onClose();
      setDesired(true);
      if (result instanceof BoostsRequired) { setRequired(result.count); setError(billingError(result)); setStage("detail"); }
      else setStage(result);
    }} />;
  const loading = !loaded || entry.powerupStatus === "loading" || entry.powerupStatus === "idle";
  const unavailable = !loading && (entry.powerupStatus !== "success" || !!skuId && !powerup);
  const balance = fromCatalog ? undefined : boostBalance(guild, entry.powerupEntitlements);
  return <Modal title={stage === "success" && powerup ? t("lFuOFF", { perkName: powerup.title }) : stage === "deactivate" && powerup ? t("iEBw1M", { perk: powerup.title }) : powerup?.title ?? t("hjvcLO")}
    onClose={close} dismissable={!busy} className="boostPowerup" size={powerup?.type === "level" ? "medium" : "large"}
    footer={stage === "success" ? <Button onClick={powerup && configurablePowerup(powerup.skuId) ? configure : close}>{t(powerup && configurablePowerup(powerup.skuId) ? "g5Ds69" : "cpT0Cq")}</Button> :
      stage === "pending" ? <Button submitting={busy} onClick={() => void verifyPowerup()}>{t("w3ND8L")}</Button> :
      stage === "deactivate" ? <><Button variant="secondary" disabled={busy} onClick={() => setStage("detail")}>{t("ETE/oC")}</Button><Button variant="danger" submitting={busy} onClick={() => void toggle(false)}>{t("PYPdl4")}</Button></> :
      powerup && !loading && !unavailable && (!fromCatalog || admin) ? <>
        {admin && activation !== "override" && <Button variant={activation === "inactive" ? "brand" : "secondary"} disabled={!!blocker || entry.powerupStatus !== "success"} submitting={busy}
          title={reason ?? (activation !== "inactive" ? `${t("TZsu1U")}\n${t("5HQUzD", { boostCount: powerup.cost })}` : undefined)} onClick={() => activation === "inactive" ? void toggle(true) : setStage("deactivate")}>
          <PowerupToggleLabel active={activation !== "inactive"} cost={powerup.cost} /></Button>}
        {admin && activation !== "inactive" && configurablePowerup(powerup.skuId) && <Button disabled={busy} onClick={configure}>{t("g5Ds69")}</Button>}
        {!admin && <Button onClick={() => { setRequired(Math.max(1, powerup.cost - availableForPowerup(guild, powerup, entry.powerupEntitlements, entry.powerups))); setStage("purchase"); }}>{t("pkK7iZ")}</Button>}
      </> : undefined}>
    {loading && !displayError ? <Spinner aria-label={t("pfChQr")} /> : unavailable || displayError && !powerup ? <div role="alert" className="boostError">{displayError || entry.powerupError || t("ZF3EfP")}<Button variant="secondary" onClick={retry}>{t("w3ND8L")}</Button></div> : powerup ? <>
      <PowerupDescription powerup={powerup} />
      {stage === "detail" && <PowerupDetails powerup={powerup} active={activation !== "inactive"} level={entry.powerups.get(boostSKUs.levels[2])?.title ?? boostLevelName(3)} balance={balance} />}
      {stage === "detail" && admin && reason && <p role="status">{reason}</p>}
      {stage === "deactivate" && <div className="boostWarning"><p>{t("7o0K+2", { perk: powerup.title })}</p><strong>{t("OVt5CC")}</strong><p>{powerup.skuId === boostSKUs.vanity ? t(guild.vanity_url_code ? "hN75yb" : "Du91Rb") :
        boostSKUs.badgePacks.some((id) => id === powerup.skuId) ? t("Vf2ZcR") : guild.member_count ? t("4jSvr1", { perk: powerup.title, memberCount: guild.member_count }) : t("cavtEo", { perk: powerup.title })}</p>
        {powerup.skuId === boostSKUs.levels[2] && guild.vanity_url_code && <p>{t("M4XL5n")}</p>}<p>{t("5HQUzD", { boostCount: powerup.cost })}</p></div>}
      {stage === "pending" && <p role="status">{t("TfxqUO")}</p>}
      {stage === "success" && configurablePowerup(powerup.skuId) && <p>{t("y3wHot", { perkName: powerup.title })}</p>}
      {displayError && <div role="alert" className="boostError">{displayError}</div>}
    </> : <BoostCatalog guildId={guildId} onSelect={setSkuId} />}
  </Modal>;
}

export async function openWidgetBoost(guildId: string, skuId: string | null): Promise<void> {
  const account = getCurrentUserId();
  if (!account) throw new DOMException(t("w6zHX/"), "AbortError");
  billingAccess(guildId, account);
  await new Promise<void>((resolve) => {
    openModal((close) => <BoostDialog guildId={guildId} account={account} initialSkuId={skuId} onClose={close} onReady={resolve} />);
  });
}
