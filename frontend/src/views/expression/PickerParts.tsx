import type { CSSProperties, ReactNode } from "react";
import { Clickable, cx, Text } from "@/components/common";
import { WindowImage } from "@/components/common/WindowImage";
import type { Guild } from "@/discord/types";
import { ChevronSmallDownIcon, LockIcon, StarIcon } from "@/icons";
import { t } from "@/i18n";
import { guildIconURL } from "@/utils/cdn";
import { guildAcronym } from "@/views/guilds/ordering";
import { useGlow, type GlowSource } from "./expressionColors";
import { usePickerRedesign } from "./pickerRedesign";
import { RankIcon } from "./rankIcons";
import type { FoldPhase } from "./sectionMotion";
import "./pickerParts.css";

export function RailPill({ selected }: { selected: boolean }) {
  return <span className="pickerRailPill" data-selected={selected} aria-hidden />;
}

export function GuildGlyph({ guild, size = 32, animate = false, locked }: { guild: Guild; size?: number; animate?: boolean; locked?: boolean }) {
  const src = guildIconURL(guild, 64, animate);
  return <span className="pickerGuild" style={{ width: size, height: size }}>
    <svg width={size} height={size} aria-hidden>
      <foreignObject width={size} height={size} mask="url(#svg-mask-squircle)">
        {src ? <WindowImage src={src} alt="" className="pickerGuildImage" draggable={false} /> :
          <span className="pickerGuildImage pickerGuildAcronym">{guildAcronym(guild.name)}</span>}
      </foreignObject>
    </svg>
    {locked && <span className="pickerGuildLock"><LockIcon size="custom" width={10} height={10} color="currentColor" /></span>}
  </span>;
}

export function PreviewStack({ items, total, framed }: { items: ReactNode[]; total: number; framed?: boolean }) {
  if (!items.length) return null;
  return <span className="pickerPreview" data-framed={framed} aria-hidden>
    {items.slice(0, 3).map((item, index) => <span key={index} className="pickerPreviewItem">{item}</span>)}
    <Text tag="span" variant="body-xs/semibold" color="none" className="pickerPreviewCount">{total.toLocaleString()}</Text>
  </span>;
}

interface ListHeaderProps {
  name: string;
  icon?: ReactNode;
  open?: boolean;
  onToggle?(): void;
  label?: string;
  locked?: boolean;
  stuck?: boolean;
  phase?: FoldPhase;
  preview?: ReactNode;
  children?: ReactNode;
}

export function ListHeader({ name, icon, open, onToggle, label, locked, stuck, phase, preview, children }: ListHeaderProps) {
  const redesign = usePickerRedesign().enabled;
  const body = <>
    {icon}
    <Text tag="span" variant="body-sm/semibold" color="none" lineClamp={1} className="pickerHeaderLabel">{name}</Text>
    {open !== undefined && <ChevronSmallDownIcon size="custom" width={16} height={16} color="currentColor" className={cx("pickerHeaderChevron", !open && "isCollapsed")} />}
    {redesign && (open === false || phase === "opening") && preview}
  </>;
  return <div className="pickerHeader" data-locked={locked} data-stuck={stuck} data-phase={phase}>
    {onToggle ? <Clickable className="pickerHeaderButton" aria-expanded={open} aria-label={label} onClick={onToggle}>{body}</Clickable> :
      <div className="pickerHeaderButton">{body}</div>}
    {children}
  </div>;
}

export function NitroDivider({ bottom }: { bottom?: boolean }) {
  if (bottom) return <div className="nitroDividerBottom" />;
  return <div className="nitroDividerTop">
    <div className="nitroDividerLine"><span><LockIcon size="xs" color="currentColor" /></span></div>
  </div>;
}

interface InspectorProps {
  graphic: ReactNode;
  source?: ReactNode;
  title: string;
  subtitle?: ReactNode;
  favorite?: boolean;
  rank?: "popular" | "added";
  locked?: boolean;
  glow?: GlowSource;
}

function InspectorGlow({ source }: { source: GlowSource }) {
  const [first, second = first, third = second] = useGlow(source) ?? [];
  const style: CSSProperties & Record<`--${string}`, string | undefined> = { "--inspector-glow-1": first, "--inspector-glow-2": second, "--inspector-glow-3": third };
  return <div className="inspectorGlow" aria-hidden><div style={style} /></div>;
}

function FloatingInspector({ graphic, source, title, subtitle, favorite, rank, locked, glow }: InspectorProps) {
  return <div className="inspector">
    {glow && <InspectorGlow source={glow} />}
    <div className="graphicPrimary" aria-hidden>{graphic}</div>
    <div className="textWrapper">
      <Text variant="body-md/medium" color="text-default" className="titlePrimary">{title}</Text>
      {subtitle && <Text variant="body-xs/medium" color="text-muted" className="titleSecondary">{subtitle}</Text>}
    </div>
    {locked && <div className="inspectorMark"><LockIcon size="custom" width={20} height={20} color="currentColor" aria-label={t("q1D42l")} /></div>}
    {favorite && <div className="inspectorMark"><StarIcon size="custom" width={20} height={20} color="currentColor" aria-label={t("+fdUkf", { names: title })} /></div>}
    {rank ? <div className="inspectorBadge" data-rank={rank}>
      <RankIcon rank={rank} />
      <Text tag="span" variant="body-sm/semibold" color="none">{t(rank === "popular" ? "TR2B4T" : "1aZ4V6")}</Text>
    </div> : source && <div className="graphicSecondary" aria-hidden>{source}</div>}
  </div>;
}

export function ExpressionInspector(props: InspectorProps) {
  const { graphic, source, title, subtitle, favorite, rank } = props;
  if (usePickerRedesign().enabled) return <FloatingInspector {...props} />;
  return <div className="inspector">
    <div className="graphicPrimary" aria-hidden>{graphic}</div>
    <div className="textWrapper">
      <Text variant="body-md/semibold" className="titlePrimary">
        {favorite && <StarIcon size="custom" width={15} height={15} color="currentColor" className="inspectorFavorite" aria-label={t("+fdUkf", { names: title })} />}
        {title}
      </Text>
      {subtitle && <Text variant="body-xs/normal" className="titleSecondary">{subtitle}</Text>}
    </div>
    {rank ? <div className="inspectorBadge" data-rank={rank}>
      <RankIcon rank={rank} />
      <Text tag="span" variant="body-sm/semibold" color="text-overlay-light">{t(rank === "popular" ? "TR2B4T" : "1aZ4V6")}</Text>
    </div> : source && <div className="graphicSecondary" aria-hidden>{source}</div>}
  </div>;
}
