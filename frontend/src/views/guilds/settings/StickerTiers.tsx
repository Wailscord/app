import { useEffect, useState } from "react";
import { Avatar, Button, Heading, Popout, Spinner, Text, Tooltip } from "@/components/common";
import type { Guild, Sticker } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t, tx } from "@/i18n";
import { BoostGemIcon, BoostGemOutlineIcon, BoostTier3Icon, CheckmarkLargeIcon, CircleXIcon, LockIcon } from "@/icons";
import type { getGuildStickerAccess } from "@/stores/actions/guildStickers";
import { api } from "@/stores/actions/messages";
import { requestMembers } from "@/stores/actions/members";
import { useCan } from "@/stores/permission";
import { useMember } from "@/stores/member";
import { getCurrentUserId, useUser } from "@/stores/user";
import { assetURL, displayAvatarURL } from "@/utils/cdn";
import { displayName } from "@/utils/names";
import { Permissions } from "@/utils/permissions";
import { togglePowerup } from "@/views/guildSpace/boosts/actions";
import type { AppliedBoost } from "@/views/guildSpace/boosts/activity";
import { boostSKUs, levelBoosts } from "@/views/guildSpace/boosts/model";
import { BoostButton, useBoostsLeft } from "./BoostUpsell";
import { StickerTile } from "./StickerTile";

const names = ["tfVXhP", "nzXtaS", "h33/uW", "BfF6ED"] as const;
const placeholder = "6e989612eab7e1c3.svg";
const shownBoosters = 5;
type Access = NonNullable<ReturnType<typeof getGuildStickerAccess>>;

function useBoosters(guildId: string, count: number) {
  const [boosters, setBoosters] = useState<string[]>();
  useEffect(() => {
    let current = true;
    api<AppliedBoost[]>("GET", `/guilds/${guildId}/premium/subscriptions`).then((rows) => {
      if (!current) return;
      const now = Date.now(), ids = new Set<string>();
      for (const { user_id: id, user, ended, ends_at: end } of rows) {
        const booster = id ?? user?.id;
        if (booster && !ended && (!end || Date.parse(end) > now)) ids.add(booster);
      }
      setBoosters([...ids]);
      requestMembers(guildId, [...ids]);
    }, () => { if (current) setBoosters([]); });
    return () => { current = false; };
  }, [guildId, count]);
  return boosters;
}

function Booster({ guildId, id, named }: { guildId: string; id: string; named?: boolean }) {
  const user = useUser(id), member = useMember(guildId, id);
  if (!user) return null;
  const name = displayName(user, member);
  const avatar = <Avatar size={32} src={displayAvatarURL(user, member, guildId, false, 32)} aria-label={user.username} />;
  return named ? <li>{avatar}<Text variant="body-sm/normal" color="text-muted" lineClamp={1}>{name}</Text></li> : <Tooltip text={name}><span>{avatar}</span></Tooltip>;
}

function Boosters({ guild, ids }: { guild: Guild; ids: string[] }) {
  if (!ids.length) return <div className="stickerBoosters">
    <Text variant="body-md/medium" color="text-strong">{t("76OoX8")}</Text>
    <Text variant="body-sm/normal">{t("DaYNQQ")}</Text>
  </div>;
  const shown = ids.length === shownBoosters ? shownBoosters : shownBoosters - 1;
  const more = ids.length - shown;
  return <div className="stickerBoosters" data-boosted>
    <div className="stickerBoosterFaces">
      {ids.slice(0, shown).map((id) => <Booster key={id} guildId={guild.id} id={id} />)}
      {more > 0 && <Popout position="bottom" renderPopout={() => <ul className="stickerBoosterList scroller-base scroller-thin">
        {ids.map((id) => <Booster key={id} guildId={guild.id} id={id} named />)}
      </ul>}><button type="button" className="stickerBoosterMore wc-focus-ring">+{Math.min(more, 99)}</button></Popout>}
    </div>
    <Text variant="body-md/normal" color="text-muted">{tx("0r7snZ", { count: ids.length, $b: (children, key) => <strong key={key}>{children}</strong> })}</Text>
  </div>;
}

function Marker({ guild, level, count }: { guild: Guild; level: number; count: number }) {
  const needed = levelBoosts[level], tier = guild.premium_tier ?? 0;
  const blocked = tier < level && count >= needed;
  const next = levelBoosts[level + 1];
  const fill = blocked || next === undefined ? 0 : Math.min(1, Math.max(0, (count - needed) / (next - needed)));
  const perk = t(names[level]);
  const text = level === 0 ? null : blocked ? t("9CtPjt", { perk })
    : <><strong>{perk}</strong><br />{t("AkLa6n", { subscribers: Math.min(count, needed), numRequired: needed })}</>;
  return <div className="stickerTrack">
    {next !== undefined && <span className="stickerTrackLine"><span style={{ height: `${fill * 100}%` }} /></span>}
    <Tooltip text={text} position="right"><span role="img" aria-label={perk} className="stickerTrackMarker" data-reached={(count >= needed && !blocked) || undefined}
      data-current={level > 0 && tier === level || undefined}>{level > 0 && tier === level && <CheckmarkLargeIcon size="xs" />}</span></Tooltip>
  </div>;
}

function NextLevel({ count, needed }: { count: number; needed: number }) {
  const [state, setState] = useState<"shown" | "leaving" | "gone">("shown");
  if (state === "gone" || count >= needed || count / needed < 0.8) return null;
  return <div className="stickerNextLevel" data-leaving={state === "leaving" || undefined}>
    <span className="stickerNextLevelMech" onAnimationEnd={() => setState("gone")}>
      <img src={assetURL("b5dad275a07851b7.svg")} alt="" /><img src={assetURL("b5dad275a07851b7.svg")} alt="" /><img src={assetURL("29bbcd72b3a00308.svg")} alt="" />
    </span>
    <Text variant="body-xs/normal" color="currentColor">{tx("qV3Erl", { numLeft: needed - count })}</Text>
    <button type="button" aria-label={t("SlM9wZ")} className="wc-focus-ring" onClick={() => setState("leaving")}><CircleXIcon size="xs" /></button>
  </div>;
}

function LockedLevel({ guild, level, extra, total, count }: { guild: Guild; level: number; extra: number; total: number; count: number }) {
  const admin = useCan(Permissions.ADMINISTRATOR, guild);
  const [busy, setBusy] = useState(false);
  const bought = count >= levelBoosts[level];
  const blocker = !bought ? undefined : !admin ? t("hwPEJR") : (guild.premium_tier ?? 0) + 1 !== level ? t("mTMkY2") : undefined;
  async function enable() {
    const account = getCurrentUserId();
    if (!account) return;
    setBusy(true);
    try { await togglePowerup(guild.id, account, boostSKUs.levels[level - 1], true); }
    catch (error) { showToast(error instanceof Error ? error.message : t("iLdiqY"), { kind: "error" }); }
    finally { setBusy(false); }
  }
  return <div className="stickerLevelNote">
    <img src={assetURL(placeholder)} alt={t("BAhswr")} width={88} height={60} />
    <Text variant="body-md/normal">{t(level === 1 ? "psMYux" : "bLykEe", { numAdditional: extra, numTotal: total })}</Text>
    <Tooltip text={blocker} shouldShow={!!blocker}><span>
      {bought ? <Button variant="success" submitting={busy} disabled={!!blocker} onClick={() => void enable()}>{t(admin ? "g7lkrU" : "dtFw5c")}</Button>
        : <BoostButton guild={guild} variant="success" required={levelBoosts[level] - count} text={t("dtFw5c")} />}
    </span></Tooltip>
  </div>;
}

interface LevelProps {
  guild: Guild;
  level: number;
  count: number;
  access: Access;
  open: (sticker?: Sticker) => void;
}

const gems = [null, BoostGemOutlineIcon, BoostGemIcon, BoostTier3Icon];

function StickerLevel({ guild, level, count, access, open }: LevelProps) {
  const { stickers, slots, tier, canUpload } = access;
  const start = slots[level - 1] ?? 0, end = slots[level], total = end - start;
  const items = stickers.slice(start, end), locked = level > tier;
  const filling = slots.findIndex((limit) => stickers.length < limit);
  const upload = canUpload && !locked && filling === level;
  const unlock = filling === level + 1 && filling > tier;
  const empty = upload ? Math.min(5 - items.length % 5, total - items.length) : 0;
  const Gem = gems[level];
  return <div className="stickerLevelRow">
    <Marker guild={guild} level={level} count={count} />
    <section className="guildStickerLevel" data-locked={locked || undefined}>
      <div className="guildStickerHeader">
        {Gem && <Gem size="lg" color={locked ? "var(--primary-500)" : "var(--guild-boosting-pink)"} />}
        <div>
          <Heading variant="heading-sm/semibold" color="text-strong" level={3}>{t(names[level])}</Heading>
          {!locked && <Text variant="body-xs/normal">{t("ZLoNtm", { numAvailable: total - items.length, numTotal: total })}</Text>}
        </div>
        {unlock ? <BoostButton guild={guild} variant="success" size="small" required={levelBoosts[tier + 1] - count} text={t("Vbkh2l")} />
          : upload ? <Button size="small" onClick={() => open()}>{t("O1REe1")}</Button>
            : locked && <><Text variant="body-md/normal">{t("t2Wbo1", { required: levelBoosts[level], decorator: "" })}</Text><LockIcon size="custom" width={30} height={30} color="var(--icon-muted)" /></>}
        <NextLevel count={count} needed={levelBoosts[level]} />
      </div>
      {(items.length > 0 || empty > 0) && <div className="guildStickerGrid" data-locked={locked || undefined}>
        {items.map((sticker) => <StickerTile key={sticker.id} guildId={guild.id} sticker={sticker} editable={access.canEdit(sticker)} edit={() => open(sticker)} />)}
        {Array.from({ length: empty }, (_, i) => <div key={i} className="guildStickerEmpty"><img src={assetURL(placeholder)} alt={t("wl4ntJ")} width={70} /></div>)}
      </div>}
      {!locked && !upload && !items.length && <div className="stickerLevelNote" data-unused><Text variant="body-md/normal">{t("lqwv0J")}</Text></div>}
      {locked && !items.length && <LockedLevel guild={guild} level={level} extra={total} total={end} count={count} />}
    </section>
  </div>;
}

export function StickerTiers({ guild, access, open }: Pick<LevelProps, "guild" | "access" | "open">) {
  const left = useBoostsLeft(guild);
  const boosters = useBoosters(guild.id, guild.premium_subscription_count ?? 0);
  if (!boosters) return <Spinner />;
  const spent = guild.features.includes("PREMIUM_TIER_3_OVERRIDE") ? 0 : levelBoosts[guild.premium_tier ?? 0] ?? 0;
  const count = guild.features.includes("MORE_STICKERS") ? levelBoosts[3] : spent + left;
  return <div className="stickerTiers">
    <Boosters guild={guild} ids={boosters} />
    {names.map((_, level) => <StickerLevel key={level} guild={guild} level={level} count={count} access={access} open={open} />)}
  </div>;
}
