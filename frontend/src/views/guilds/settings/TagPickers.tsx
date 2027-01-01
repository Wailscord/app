import { useId, useState } from "react";
import { Button, Popout, Text, Tooltip } from "@/components/common";
import { standardBadges, tagPacks, type ServerTagFields } from "@/discord/serverTag";
import { t } from "@/i18n";
import { BoostGemIcon, ChevronSmallDownIcon, ChevronSmallUpIcon, EyeDropperIcon, LockIcon, RefreshIcon } from "@/icons";
import { TagBadge } from "@/icons/TagBadge";
import { guildSpaceEntry, loadGuildSpacePowerups, useGuildSpaceStore } from "@/stores/guildSpace";
import { hexToInt } from "@/utils/colors";
import { rgbHex } from "@/utils/profileColors";
import { boostSKUs } from "@/views/guildSpace/boosts/model";
import { ColorControls } from "@/views/settings/ProfileColorSettings";
import { navigateSwatches } from "./GuildAppearance";

const badgeLabels = [
  "+4RpVO", "08tAb0", "0opW02", "M90TUl", "G8H5XZ", "hcPaJA", "Zg3hHZ", "WjcnZD", "OLVr2Z",
  "fSU0qj", "FImC7X", "Kswg0Y", "ALJkb2", "Xpb5FV", "Q9Mv1c", "qCL3jX", "HWyuRl", "YTpD+b",
  "8MDV4p", "q4KKjI", "jTxbHc", "s0jeu5", "teQDPB", "SAUCGD", "Mpxtar", "qCpIw3", "zE/nMU",
  "Rp2AbV", "Jw25U0", "s2U0Nw", "AWIIQw", "ZzsbQp", "uGSJSU", "BGZKO9", "Rqq6To", "o1OjGD",
  "76qj8a", "mFQo1S", "fTwuEi", "TzZYZM", "6euAa8",
] as const;
const palettes = [
  ["#ff1c90", "#ff7fc0", "DfOkjB", "833OIT"],
  ["#ff8f1c", "#ffae77", "i7TMkd", "uHgff/"],
  ["#eebe1a", "#fffc7f", "EpIKg1", "i9+g+g"],
  ["#32a070", "#57b59e", "m82c+Z", "xcoOBS"],
  ["#32839a", "#71c2d9", "5QmjOP", "/MyjZS"],
  ["#8a43ff", "#bd95ff", "jp+PMl", "aQjtas"],
  ["#9b3fe5", "#cc8dff", "WSnCYH", "wh9c5W"],
  ["#942e8f", "#d46cb5", "TP5bJs", "jFf82F"],
  ["#d14242", "#ff8989", "yUcPH5", "+HA2GW"],
  ["#814300", "#a88a6c", "PI13GO", "hZU6aR"],
  ["#717224", "#c3c3c3", "1lKfMQ", "6Gh+v1"],
  ["#5d1d47", "#c58fbb", "pvqjJg", "RMfRP9"],
  ["#222222", "#cccccc", "Ts4j0M", "ZBQ1JR"],
] as const;
const twoColors = new Set([0, 3, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 22, 23, 27, 33, 35, 36, 37, 38, 39]);

export function TagUnlock({ onClick, small }: { onClick(): void; small?: boolean }) {
  return <Button variant="expressive" icon={BoostGemIcon} size={small ? "small" : "medium"} onClick={onClick}>{t("+7XY31")}</Button>;
}

interface Selection {
  value: ServerTagFields;
  change: (patch: Partial<ServerTagFields>) => void;
}

export function BadgePicker({ guildId, features, value, change, unlock }: Selection & {
  guildId: string; features: string[]; unlock(): void;
}) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const packs = useGuildSpaceStore((s) => s.entries.get(guildId)?.powerups);
  const locked = tagPacks.filter((pack) => !features.includes(pack.feature));
  function pick(badge: number) {
    const selected = (value.badge ?? standardBadges[0]) === badge;
    return <button type="button" className="wc-focus-ring" key={badge} aria-pressed={selected} aria-label={t(badgeLabels[badge])}
      onClick={() => change({ badge })}><TagBadge badge={badge} size={32} /></button>;
  }
  return <section>
    <Text id={id} variant="body-md/medium" color="text-strong">{t("pb7lpK")}</Text>
    <Text variant="body-sm/normal" color="text-subtle">{t("X4LEbC")}</Text>
    <div className="serverTagGrid" role="group" aria-labelledby={id} aria-description={t("5AQGuZ")} onKeyDown={navigateSwatches}>
      {standardBadges.map(pick)}
      {tagPacks.map((pack) => features.includes(pack.feature) && pack.badges.map(pick))}
    </div>
    {!!locked.length && (!expanded ? <div className="serverTagCollapsed">
      <div className="serverTagGrid" aria-hidden>{locked[0].badges.map((badge) => <span key={badge}><TagBadge badge={badge} size={32} /></span>)}</div>
      <button type="button" className="serverTagExpand wc-focus-ring" aria-expanded={false} onClick={() => {
        setExpanded(true);
        if (guildSpaceEntry(guildId).powerupStatus === "idle") void loadGuildSpacePowerups(guildId).catch(() => undefined);
      }}>{t("2tkPDy")}<ChevronSmallDownIcon size="sm" /></button>
    </div> : <>
      <div className="serverTagGrid serverTagLocked" onKeyDown={navigateSwatches}>
        {tagPacks.map((pack, index) => {
          if (features.includes(pack.feature)) return null;
          const packName = packs?.get(boostSKUs.badgePacks[index])?.title;
          const hint = packName ? t("ECl8SQ", { packName }) : t("+7XY31");
          return pack.badges.map((badge) => <Tooltip key={badge} text={hint}>
            <button type="button" className="wc-focus-ring" aria-label={t(badgeLabels[badge])} aria-description={hint} onClick={unlock}>
              <TagBadge badge={badge} size={32} /><LockIcon size="md" aria-hidden />
            </button>
          </Tooltip>);
        })}
      </div>
      <div className="serverTagUnlock"><Text variant="body-sm/normal">{t("G3qiHu")}</Text><TagUnlock onClick={unlock} small /></div>
      <button type="button" className="serverTagExpand wc-focus-ring" aria-expanded onClick={() => setExpanded(false)}>{t("idxnf7")}<ChevronSmallUpIcon size="sm" /></button>
    </>)}
  </section>;
}

export function TagColors({ value, change }: Selection) {
  const badge = value.badge ?? standardBadges[0];
  const { badge_color_primary: primary, badge_color_secondary: secondary } = value;
  const preset = palettes.findIndex(([a, b]) => a === primary && b === secondary);
  const reset = primary == null && secondary == null;
  const first = primary ?? palettes[0][0];
  const second = secondary ?? palettes[0][1];
  const id = useId();
  return <section>
    <Text id={id} variant="body-md/medium" color="text-strong">{t("zSbMdX")}</Text>
    <div className="serverTagGrid" role="group" aria-labelledby={id} aria-description={t("ovbW0Z")} onKeyDown={navigateSwatches}>
      {palettes.map(([a, b, label, accent], index) => <button type="button" className="wc-focus-ring" key={a} aria-pressed={index === preset}
        aria-label={t("g79C8T", { primaryColor: t(label), secondaryColor: t(accent) })}
        onClick={() => change({ badge_color_primary: a, badge_color_secondary: b })}>
        <TagBadge badge={badge} size={32} primary={a} secondary={b} />
      </button>)}
      <Tooltip text={t("4lP3/H")}><button type="button" className="wc-focus-ring" aria-pressed={reset} aria-label={t("4lP3/H")}
        onClick={() => change({ badge_color_primary: null, badge_color_secondary: null })}>
        <TagBadge badge={badge} size={32} /><RefreshIcon size="custom" width={12} height={12} aria-hidden />
      </button></Tooltip>
      <Popout position="top" renderPopout={({ closePopout }) => <div className="serverTagColors" role="dialog" aria-label={t("JhNpgy")}>
        <Text variant="body-xs/semibold">{t("JhNpgy")}</Text>
        <div className="serverTagChannels">
          <div className="profileColorPicker" role="group" aria-label={t("C3KTQk")}>
            <strong><span style={{ backgroundColor: first }} />{t("C3KTQk")}</strong>
            <ColorControls color={hexToInt(first)} close={closePopout} onChange={(color) => change({ badge_color_primary: rgbHex(color).toLowerCase() })} />
          </div>
          {twoColors.has(badge) && <div className="profileColorPicker" role="group" aria-label={t("8elvy6")}>
            <strong><span style={{ backgroundColor: second }} />{t("8elvy6")}</strong>
            <ColorControls color={hexToInt(second)} close={closePopout} onChange={(color) => change({ badge_color_secondary: rgbHex(color).toLowerCase() })} />
          </div>}
        </div>
      </div>}>
        <button type="button" className="wc-focus-ring" aria-haspopup="dialog" aria-pressed={!reset && preset === -1}
          aria-label={t("hr4D2X", { primaryColor: first, secondaryColor: second })}><EyeDropperIcon width={20} height={20} /></button>
      </Popout>
    </div>
  </section>;
}
