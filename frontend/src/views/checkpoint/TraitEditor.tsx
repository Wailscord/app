import { useEffect, useId, useMemo, useRef, useState } from "react";
import { t, tx, useLocale, type MessageKey } from "@/i18n";
import {
  CalendarIcon, ChatIcon, ChevronSmallDownIcon, CircleMinusIcon, EmojiSlightlySmilingFaceIcon,
  GameControllerIcon, LockIcon, MicrophoneIcon, NitroWheelIcon, ServerIcon,
} from "@/icons";
import { catalog, categoryName, type Rarity } from "./catalog";
import { CharacterArt, traitImage } from "./CharacterArt";
import { topPercent } from "./flow";
import { allowedTrait, colorways, minimumPercentile, optionIds, outfitFamily, traitPercentile } from "./traits";
import type { Character, Stats, Trait } from "./types";

type Category = Trait | "outfit_color";
type RankedTrait = Exclude<Trait, "base">;
interface EditorProps {
  trait: Trait | "finalize";
  value: Character;
  stats: Stats | null;
  hasNitro: boolean;
  saved: Character | null;
  onChange(value: Character): void;
}

interface Badge {
  label: MessageKey;
  color: string;
}

interface Choice {
  id: number;
  choice: number;
  name: string;
  rarity?: Rarity;
  badge?: Badge;
  locked: boolean;
  nitroPreview: boolean;
  label: string;
  detail: string;
  thumbnail?: string;
}

const rarityInfo: Record<Rarity, Badge> = {
  default: { label: "bP4GV1", color: "#FFE047" },
  common: { label: "QwkKWr", color: "#35ED7E" },
  rare: { label: "KLmNgL", color: "#EF3054" },
  epic: { label: "hAmdLZ", color: "#7D53DE" },
  ultra: { label: "Tv4xyf", color: "#FC7A1E" },
  nitro: { label: "0ModIv", color: "#ABACB2" },
};
const earnedLabel: Record<Trait, MessageKey> = {
  base: "SMXZXX", face: "q8GA6h", outfit: "xGh/fq", hat: "QqeBEO", shoes: "BaI4wD", wearable: "l57q3i", aura: "fYp+yq",
};
const noneLabel: Record<Exclude<RankedTrait, "face">, MessageKey> = {
  outfit: "kcAWvo", hat: "RYvRmE", shoes: "KHsJlD", wearable: "lbzScK", aura: "mRPtBV",
};
const conditions: Record<RankedTrait, { common: MessageKey; lockedCommon: MessageKey; top: MessageKey; lockedTop: MessageKey }> = {
  face: { common: "mmlFSp", lockedCommon: "Yi9yiQ", top: "PNMVaH", lockedTop: "ZHmprE" },
  outfit: { common: "7ycqkx", lockedCommon: "Wpd6ol", top: "stpl+C", lockedTop: "tU2fxW" },
  hat: { common: "TTkbUY", lockedCommon: "5+8d3J", top: "2UDofx", lockedTop: "X9NBcv" },
  shoes: { common: "vX6Vdt", lockedCommon: "cyJktg", top: "cbssIC", lockedTop: "Yjz+5u" },
  wearable: { common: "ZHs2bR", lockedCommon: "2tBPVn", top: "yoZxcn", lockedTop: "HPCBcH" },
  aura: { common: "m9gYwn", lockedCommon: "uT5tyB", top: "mCmdPk", lockedTop: "5Mc39J" },
};

function description(trait: Trait, rarity: Rarity | undefined, locked: boolean, hasNitro: boolean): string {
  if (rarity === "default" || trait === "base") return t("4aaADG");
  if (!rarity) return trait === "face" ? "" : t(noneLabel[trait]);
  if (rarity === "nitro") return t(hasNitro ? "sQ1bDT" : "vic5bB");
  const messages = conditions[trait];
  if (rarity === "common") return t(locked ? messages.lockedCommon : messages.common);
  return t(locked ? messages.lockedTop : messages.top, { percent: 100 - minimumPercentile[rarity] });
}

const metrics = {
  face: { icon: MicrophoneIcon, label: "3/T12E", value: (s: Stats) => s.voice.total_voice_minutes },
  outfit: { icon: ChatIcon, label: "wWKySP", value: (s: Stats) => s.messages.num_messages_sent },
  hat: { icon: ServerIcon, label: "M+a+t1", value: (s: Stats) => s.guilds.guilds[0]?.num_days_interacted },
  shoes: { icon: EmojiSlightlySmilingFaceIcon, label: "ZTDCIv", value: (s: Stats) => s.emojis.num_emojis_sent },
  wearable: { icon: GameControllerIcon, label: "HM2fjf", value: (s: Stats) => s.games.total_games_played },
  aura: { icon: CalendarIcon, label: "4N5p4D", value: (s: Stats) => s.games.total_days_played },
} as const;

function Heading({ trait, stats }: Pick<EditorProps, "trait" | "stats">) {
  const locale = useLocale();
  if (trait === "finalize") return <h2>{t("q2nj/Z")}</h2>;
  if (trait === "base" || !stats) return <h2>{t(categoryName[trait])}</h2>;
  const { icon: Icon, label, value } = metrics[trait];
  const count = value(stats);
  if (count == null) return <h2>{t(categoryName[trait])}</h2>;
  const percent = topPercent(traitPercentile(trait, stats));
  const amount = Math.round(count);
  return (
    <h2 className="cp-traits-stat" aria-label={t(percent == null ? "+CCx/D" : "USo6cU", { value: amount, label: t(label), percent })}>
      <strong>{amount.toLocaleString(locale)}</strong>
      <span><Icon size="xs" color="currentColor" />{t(label)}</span>
      {percent != null && <small>{t("fOGKA4", { percent })}</small>}
    </h2>
  );
}

const primary: Category[] = ["base", "outfit_color", "outfit"];
const more: Trait[] = ["aura", "wearable", "shoes", "hat", "face"];

function Categories({ category, blocked, onSelect }: { category: Category; blocked: boolean; onSelect(category: Category): void }) {
  const secondary = !primary.includes(category);
  return (
    <div role="group" aria-label={t("Zl5vPW")} className="cp-traits-categories">
      {primary.map(key => <button key={key} type="button" aria-pressed={category === key} disabled={blocked}
        onClick={() => onSelect(key)}>{t(categoryName[key])}</button>)}
      <label data-active={secondary}>
        <select value={secondary ? category : ""} disabled={blocked}
          aria-label={secondary ? t("QX1VPx", { category: t(categoryName[category]) }) : t("jepsQ6")}
          onChange={event => onSelect(event.currentTarget.value as Trait)}>
          <option value="" disabled hidden>{t("iXpQc+")}</option>
          {more.map(key => <option key={key} value={key}>{t(categoryName[key])}</option>)}
        </select>
        <ChevronSmallDownIcon size="xs" color="currentColor" />
      </label>
    </div>
  );
}

function useOptions(category: Category, { value, stats, hasNitro, saved }: EditorProps, lastColors: Record<number, number>) {
  const locale = useLocale();
  const field: Trait = category === "outfit_color" ? "outfit" : category;
  const selected = category === "outfit" ? outfitFamily(value.outfit) : value[field];
  const showRarity = category !== "base" && category !== "outfit_color";
  return useMemo(() => {
    const ids = category === "outfit_color" ? colorways[outfitFamily(value.outfit)] ?? [] : optionIds[field];
    let earnedCount = 0;
    let totalCount = 0;
    const options = ids.map((id): Choice => {
      const choice = category === "outfit" ? (id === selected ? value.outfit : lastColors[id] ?? id) : id;
      const item = catalog[field][id];
      const rarity = item?.rarity;
      const badge = showRarity && rarity ? rarityInfo[rarity] : undefined;
      const allowed = allowedTrait(field, choice, stats, hasNitro, saved);
      const locked = !allowed && rarity !== "nitro";
      const name = category === "outfit_color" && id === outfitFamily(id) ? t("0Rlazk") : t(item?.name ?? "ptXc9l");
      const detail = description(field, rarity, locked, hasNitro);
      const status = !allowed ? t(locked ? "AEDeza" : "F52sSw") : undefined;
      const label = [name, status, badge && t(badge.label), detail].filter(Boolean).join(", ");
      const thumbnail = catalog[field][choice]?.thumbnail;
      if (rarity) {
        totalCount++;
        if (allowed && (rarity !== "nitro" || hasNitro)) earnedCount++;
      }
      return { id, choice, name, rarity, badge, locked, detail, label,
        nitroPreview: !allowed && rarity === "nitro", thumbnail: thumbnail && traitImage(thumbnail) };
    });
    return { field, selected, options, earnedCount, totalCount };
  }, [category, field, selected, lastColors, value.outfit, stats, hasNitro, saved, showRarity, locale]);
}

interface GridProps {
  category: Category;
  selected: number;
  options: Choice[];
  onHover(option?: Choice): void;
  onSelect(id: number): void;
}

function ChoiceGrid({ category, selected, options, onHover, onSelect }: GridProps) {
  const group = useId();
  const timeout = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timeout.current), []);
  function hover(option?: Choice) {
    window.clearTimeout(timeout.current);
    if (!option || option.id === selected) onHover();
    else timeout.current = window.setTimeout(() => onHover(option), 250);
  }
  return (
    <div className="cp-traits-grid" role="radiogroup" aria-label={t(categoryName[category])}
      onMouseLeave={() => hover()} onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget) && !event.currentTarget.matches(":hover")) hover();
      }} onKeyDown={event => { if (event.key.startsWith("Arrow")) event.stopPropagation(); }}>
      {options.map(option => (
        <label key={option.id} className="cp-traits-option" data-locked={option.locked} data-nitro-preview={option.nitroPreview}
          data-selected={option.id === selected} onMouseEnter={() => hover(option)} onFocus={() => hover(option)}>
          <input type="radio" name={group} aria-label={option.label} checked={option.id === selected}
            aria-disabled={option.locked} onChange={() => {
              if (option.locked) return;
              hover();
              onSelect(option.choice);
            }} />
          {option.thumbnail ? <img src={option.thumbnail} alt="" draggable={false} /> : <CircleMinusIcon size="lg" />}
          {option.locked && <LockIcon size="xs" className="cp-traits-lock" />}
          {option.badge && (option.rarity === "nitro"
            ? <NitroWheelIcon size="xs" className="cp-traits-nitro" color="currentColor" />
            : <span className="cp-traits-dot" style={{ backgroundColor: option.badge.color }} />)}
        </label>
      ))}
    </div>
  );
}

export function TraitEditor(props: EditorProps) {
  const { trait, value, stats, hasNitro, saved, onChange } = props;
  const [tab, setTab] = useState<Category>("base");
  const [hovered, setHovered] = useState<Choice>();
  const [lastColors, setLastColors] = useState<Record<number, number>>(() => {
    const colors: Record<number, number> = {};
    if (saved?.outfit) colors[outfitFamily(saved.outfit)] = saved.outfit;
    if (value.outfit) colors[outfitFamily(value.outfit)] = value.outfit;
    return colors;
  });
  const category = trait === "finalize" ? tab : trait;
  const { field, selected, options, earnedCount, totalCount } = useOptions(category, props, lastColors);
  const active = hovered && options.includes(hovered) ? hovered : options.find(option => option.id === selected);
  const preview = active && active.choice !== value[field] ? { ...value, [field]: active.choice } : value;
  function select(id: number) {
    if (field === "outfit" && id) setLastColors(colors => ({ ...colors, [outfitFamily(id)]: id }));
    onChange({ ...value, [field]: id });
  }
  return (
    <div className="cp-traits">
      <CharacterArt className="cp-traits-preview" character={preview} />
      <div className="cp-traits-controls">
        <Heading trait={trait} stats={stats} />
        {trait === "finalize"
          ? <Categories category={tab} blocked={!allowedTrait(field, value[field], stats, hasNitro, saved)}
              onSelect={next => { setHovered(undefined); setTab(next); }} />
          : <div className="cp-traits-earned">
              {tx(earnedLabel[field], { earnedCount, totalCount, countHook: (text, key) => <strong key={key}>{text}</strong> })}
            </div>}
        {options.length
          ? <ChoiceGrid key={category} category={category} selected={selected} options={options}
              onHover={setHovered} onSelect={select} />
          : <div className="cp-traits-details"><h3>{t("zsYYN1")}</h3><p>{t("BkuqWx")}</p></div>}
        {active && <div className="cp-traits-details">
          <h3>{active.name}
            {category === "outfit_color" && <span> / {t(catalog.outfit[outfitFamily(active.id)].name)}</span>}
            {active.badge && <small style={{ backgroundColor: active.badge.color }} data-rarity={active.rarity}>{t(active.badge.label)}</small>}
          </h3>
          <p>{active.detail}</p>
        </div>}
      </div>
    </div>
  );
}
