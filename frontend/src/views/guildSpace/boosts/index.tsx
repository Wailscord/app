import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { Anchor, Button, cx, Heading, Modal, Spinner, Text } from "@/components/common";
import { IllustratedModal } from "@/components/common/IllustratedModal";
import { BadgeIcon, BoostGemIcon, BoostGemSlashIcon, CircleInformationIcon, FileUpIcon, GifIcon, HeadphonesIcon, ImagesIcon, LinkIcon, PaintPaletteIcon, ReactionIcon, ScreenArrowIcon, ShieldUserIcon, SoundboardIcon, StarIcon, StickerIcon, TagIcon, UploadIcon } from "@/icons";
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
import { perkExample } from "./PerkExample";
import { LevelArtwork } from "./LevelArtwork";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { availableForPowerup, boostActivation, boostBalance, boostBlocker, boostLevelName, boostSKUs, configurablePowerup, type BoostBalance } from "./model";
import type { TierPerk } from "./tierPerks";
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
  const labels: Record<string, TierPerk> = {
    VIDEO_QUALITY_1080_60FPS: { icon: ScreenArrowIcon, text: t("y4ft4D") }, AUDIO_BITRATE_128_KBPS: { icon: HeadphonesIcon, text: t("zoT1ZE", { bitrate: 128 }) },
    AUDIO_BITRATE_256_KBPS: { icon: HeadphonesIcon, text: t("zoT1ZE", { bitrate: 256 }) }, AUDIO_BITRATE_384_KBPS: { icon: HeadphonesIcon, text: t("zoT1ZE", { bitrate: 384 }) },
    INVITE_SPLASH: { icon: ImagesIcon, text: t("Qwlpov") }, ANIMATED_ICON: { icon: GifIcon, text: t("PbAyub") }, ROLE_ICONS: { icon: ShieldUserIcon, text: t("6PV6Qc") },
    MAX_FILE_SIZE_50_MB: { icon: UploadIcon, text: t("aFRl53", { uploadSizeLimit: t("M6qV8j") }) }, BANNER: { icon: ImagesIcon, text: t("1a5rjl") }, ANIMATED_BANNER: { icon: GifIcon, text: t("1+Vmh9") },
    VANITY_URL: { icon: StarIcon, text: t("5XZKy/") }, MAX_FILE_SIZE_100_MB: { icon: UploadIcon, text: t("aFRl53", { uploadSizeLimit: t("yMOW8D") }) },
  };
  const perks: TierPerk[] = [
    { icon: ReactionIcon, text: t("NXvV0+", { totalEmojis: features.total_emoji_slots, additionalEmojis: features.additional_emoji_slots }) },
    { icon: StickerIcon, text: t("ZEvvPz", { totalStickers: features.total_sticker_slots, additionalStickers: features.additional_sticker_slots }) },
    { icon: SoundboardIcon, text: t("s9u/E7", { totalSoundboards: features.total_sound_slots, additionalSoundboards: features.additional_sound_slots }) },
    ...features.features.flatMap((feature) => labels[feature] ?? []),
  ];
  return <div className="boostFeatures">{perks.map(({ icon: Icon, text }) => <div key={text}><Icon size="custom" width={20} height={20} aria-hidden /><Text variant="body-sm/medium">{text}</Text></div>)}</div>;
}
const shortDate = (date: string) => new Intl.DateTimeFormat(getLocale(), { dateStyle: "medium" }).format(new Date(date));

function PowerupNotes({ powerup, active, level, balance }: { powerup: GuildSpacePowerup; active: boolean; level: string; balance?: BoostBalance }) {
  const removal = active && powerup.storeRemovalDate ? shortDate(powerup.storeRemovalDate) : undefined;
  return <>
    {!!powerup.deactivationCooldownPeriodDays && powerup.deactivationCooldownPeriodDays > 0 && <div className="boostCooldown"><CircleInformationIcon size="xs" color="var(--text-muted)" aria-hidden />
      <Text variant="body-sm/medium" color="text-muted">{t("GMhQcE", { cooldownDays: powerup.deactivationCooldownPeriodDays })}</Text></div>}
    {powerup.storeRemovalDate && <Text variant="body-sm/semibold" color="text-feedback-warning">{t("6e2ry1", { dateString: shortDate(powerup.storeRemovalDate) })}</Text>}
    {removal && <Text variant="body-sm/normal">{tx("jd8fki", { startDate: removal, endDate: removal, perkName: powerup.title, boostCount: powerup.cost })}</Text>}
    {powerup.skuId === boostSKUs.vanity && <>
      <Text variant="body-sm/normal">{t("NAFGkH", { level })}</Text>
      <Text variant="body-sm/medium">{tx("fXE30d", { helpDeskArticle: "https://support.discord.com/hc/articles/115001542132", $link: (children, key, url) => <Anchor key={key} href={url}>{children}</Anchor> })}</Text>
    </>}
    {balance && <dl className="boostBalance"><dt>{t("BdRXZA")}</dt><dd>{balance.available}</dd><dt>{t("xvgIVG")}</dt><dd>{balance.spent}</dd><dt>{t("/F7Z2y")}</dt><dd>{balance.total}</dd></dl>}
  </>;
}
function PowerupCost({ powerup }: { powerup: GuildSpacePowerup }) {
  return <div className="boostCost"><BoostGemIcon width={20} height={20} color="var(--guild-boosting-pink)" aria-hidden /><Text variant="heading-md/medium" color="text-muted">{powerup.type === "level" ?
    t("pob/cL", { subscriptions: [2, 7, 14][boostSKUs.levels.findIndex((id) => id === powerup.skuId)] ?? 0 }) : t("gDsyB9", { numSubscriptions: powerup.cost })}</Text></div>;
}
function PowerupDescription({ powerup, children }: { powerup: GuildSpacePowerup; children?: ReactNode }) {
  const example = perkExample(powerup.skuId);
  return <div className="perkDialogBody">
    <div className="perkDialogSide">
      <div className="perkDialogArt"><PowerupImage powerup={powerup} /></div>
      <div className="perkDialogText"><div><Heading variant="heading-xl/semibold">{powerup.title}</Heading><PowerupCost powerup={powerup} /></div>
        {powerup.type === "level" ? <LevelFeatures powerup={powerup} /> : <Text variant="body-md/normal">{powerup.description}</Text>}
        {children}</div>
    </div>
    {example && <div className="perkDialogExample">{example}</div>}
  </div>;
}
function DeactivateWarning({ powerup, vanity, members }: { powerup: GuildSpacePowerup; vanity: boolean; members?: number | null }) {
  const perk = powerup.title;
  return <>
    {powerup.type === "level" ? <LevelFeatures powerup={powerup} /> : <div className="perkDialogArt boostDisableArt"><PowerupImage powerup={powerup} /></div>}
    <div className="boostWarning"><Text variant="body-sm/medium" color="text-feedback-critical">{t("OVt5CC")}</Text>
      <Text variant="body-sm/medium">{powerup.skuId === boostSKUs.vanity ? t(vanity ? "hN75yb" : "Du91Rb") :
        boostSKUs.badgePacks.some((id) => id === powerup.skuId) ? t("Vf2ZcR") : members ? t("4jSvr1", { perk, memberCount: members }) : t("cavtEo", { perk })}</Text>
      {powerup.skuId === boostSKUs.levels[2] && vanity && <Text variant="body-sm/semibold" color="text-feedback-critical">{t("M4XL5n")}</Text>}
      <Text variant="body-sm/medium">{t("5HQUzD", { boostCount: powerup.cost })}</Text></div>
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

export function blockerMessage(blocker: ReturnType<typeof boostBlocker>, items: ReadonlyMap<string, GuildSpacePowerup>) {
  if (!blocker) return;
  if (blocker.kind === "included") return t("WRRYUT", { perkName: items.get(boostSKUs.levels[2])?.title ?? t("BfF6ED") });
  const skuId = blocker.skuId ?? "";
  return t(blocker.kind === "dependency" ? "1B8AZr" : "vCEBiS", { perk: items.get(skuId)?.title ?? skuId });
}

export type BoostStage = "detail" | "deactivate" | "success" | "pending" | "purchase" | "configure";
interface BoostDialogProps {
  guildId: string;
  account: string;
  initialSkuId: string | null;
  initialStage?: BoostStage;
  missingBoosts?: number;
  onClose: () => void;
  onReady?: () => void;
  fromCatalog?: boolean;
}

export function PowerupToggleLabel({ active, cost }: { active: boolean; cost: number }) {
  const Icon = active ? BoostGemSlashIcon : BoostGemIcon;
  return <span className="boostToggleLabel">{tx(active ? "uzQpQd" : "ad2Mfj", { boostCount: cost, dotHook: (_children, key) => <span key={key} aria-hidden>{"\u2022"}</span>,
    boostIconHook: (_children, key) => <Icon key={key} size="sm" aria-hidden /> })}</span>;
}

function PowerupEnabled({ powerup, configure, close }: { powerup: GuildSpacePowerup; configure(): void; close(): void }) {
  const page = configurablePowerup(powerup.skuId);
  return <IllustratedModal title={t("lFuOFF", { perkName: powerup.title })} subtitle={page && t("y3wHot", { perkName: powerup.title })} graphic={<PowerupImage powerup={powerup} />}
    onClose={close} footer={<Button onClick={page ? configure : close}>{t(page ? "g5Ds69" : "cpT0Cq")}</Button>} />;
}

export function BoostDialog({ guildId, account, initialSkuId, initialStage = "detail", missingBoosts = 0, onClose, onReady, fromCatalog = false }: BoostDialogProps) {
  const currentAccount = useCurrentUser()?.id;
  const guild = useGuild(guildId);
  const admin = useAccess(() => guild != null && can(Permissions.ADMINISTRATOR, guild));
  useGuildSpaceStore((state) => state.v);
  const entry = guildSpaceEntry(guildId);
  const [skuId, setSkuId] = useState(initialSkuId);
  const [stage, setStage] = useState(initialStage);
  const [required, setRequired] = useState(missingBoosts);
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
  const leaveStage = () => { if (stage === initialStage) onClose(); else setStage("detail"); };
  if (stage === "configure" && powerup) return <PowerupConfiguration guildId={guildId} account={account} powerup={powerup} onClose={leaveStage} />;
  if (stage === "success" && powerup) return <PowerupEnabled powerup={powerup} configure={configure} close={close} />;
  if (stage === "purchase") return <BoostPurchase quiet={admin} guildId={guildId} account={account} required={required} onClose={leaveStage}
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
  const titled = !powerup || stage !== "detail";
  return <Modal title={stage === "deactivate" && powerup ? t("iEBw1M", { perk: powerup.title }) : titled ? powerup?.title ?? t("hjvcLO") : undefined}
    subtitle={stage === "deactivate" && powerup ? t("7o0K+2", { perk: powerup.title }) : undefined} aria-label={titled ? undefined : powerup?.title}
    onClose={close} dismissable={!busy} className={cx("boostPowerup", !titled && "perkDialog")} size={!powerup ? "large" : stage === "deactivate" ? powerup.type === "level" ? "medium" : "small" : stage === "detail" && perkExample(powerup.skuId) ? "dynamic" : "medium"}
    footer={stage === "pending" ? <Button submitting={busy} onClick={() => void verifyPowerup()}>{t("w3ND8L")}</Button> :
      stage === "deactivate" ? <><Button variant="secondary" disabled={busy} onClick={() => setStage("detail")}>{t("ETE/oC")}</Button><Button variant="danger" submitting={busy} onClick={() => void toggle(false)}>{t("PYPdl4")}</Button></> :
      powerup && !loading && !unavailable && (!fromCatalog || admin) ? <>
        {admin && activation !== "override" && <Button variant={activation === "inactive" ? "brand" : "secondary"} disabled={!!blocker || entry.powerupStatus !== "success"} submitting={busy}
          title={reason ?? (activation !== "inactive" ? `${t("TZsu1U")}\n${t("5HQUzD", { boostCount: powerup.cost })}` : undefined)} onClick={() => activation === "inactive" ? void toggle(true) : setStage("deactivate")}>
          <PowerupToggleLabel active={activation !== "inactive"} cost={powerup.cost} /></Button>}
        {admin && activation !== "inactive" && configurablePowerup(powerup.skuId) && <Button disabled={busy} onClick={configure}>{t("g5Ds69")}</Button>}
        {!admin && <Button onClick={() => { setRequired(Math.max(1, powerup.cost - availableForPowerup(guild, powerup, entry.powerupEntitlements, entry.powerups))); setStage("purchase"); }}>{t("pkK7iZ")}</Button>}
      </> : undefined}>
    {loading && !displayError ? <Spinner aria-label={t("pfChQr")} /> : unavailable || displayError && !powerup ? <div role="alert" className="boostError">{displayError || entry.powerupError || t("ZF3EfP")}<Button variant="secondary" onClick={retry}>{t("w3ND8L")}</Button></div> : powerup ? <>
      {stage === "deactivate" ? <DeactivateWarning powerup={powerup} vanity={!!guild.vanity_url_code} members={guild.member_count} /> : <PowerupDescription powerup={powerup}>
        {stage === "detail" && <PowerupNotes powerup={powerup} active={activation !== "inactive"} level={entry.powerups.get(boostSKUs.levels[2])?.title ?? boostLevelName(3)} balance={balance} />}
        {stage === "detail" && admin && reason && <Text role="status" variant="body-sm/normal">{reason}</Text>}
      </PowerupDescription>}
      {stage === "pending" && <p role="status">{t("TfxqUO")}</p>}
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
