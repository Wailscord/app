import { useId, useState, type CSSProperties, type ReactNode } from "react";
import { Badge, cx } from "@/components/common";

const SQUIRCLE = "M0 17.4545C0 11.3449 0 8.29005 1.18902 5.95647C2.23491 3.90379 3.90379 2.23491 5.95647 1.18902C8.29005 0 11.3449 0 17.4545 0H22.5455C28.6551 0 31.71 0 34.0435 1.18902C36.0962 2.23491 37.7651 3.90379 38.811 5.95647C40 8.29005 40 11.3449 40 17.4545V22.5455C40 28.6551 40 31.71 38.811 34.0435C37.7651 36.0962 36.0962 37.7651 34.0435 38.811C31.71 40 28.6551 40 22.5455 40H17.4545C11.3449 40 8.29005 40 5.95647 38.811C3.90379 37.7651 2.23491 36.0962 1.18902 34.0435C0 31.71 0 28.6551 0 22.5455V17.4545Z";

export function RailIcon({ children, count = 0, rounded = false, dimmed = false, lowImportance, badge, badgeSize, upperBadge }: {
  children: ReactNode; count?: number; rounded?: boolean; dimmed?: boolean; lowImportance?: boolean; badge?: ReactNode; upperBadge?: ReactNode;
  badgeSize?: { width: number; height: number };
}) {
  const id = useId();
  const [focused, setFocused] = useState(false);
  const width = badgeSize?.width ?? (count < 10 ? 16 : count < 100 ? 22 : 30);
  const height = badgeSize?.height ?? 16;
  return (
    <div className="blob_wrapper" style={{ width: 40, height: 40 }} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}>
      <svg width={48} height={48} viewBox="-4 -4 48 48" className={cx("blob_svg blob_shiftSVG", dimmed && "rail-muted")} overflow="visible" role="none">
        <defs><path id={`${id}-shape`} d={rounded ? "M0 20a20 20 0 1 1 40 0a20 20 0 1 1-40 0" : SQUIRCLE} /></defs>
        <mask id={id} x={0} y={0} width={40} height={40} fill="black">
          <use href={`#${id}-shape`} fill="white" />
          {(count > 0 || badge) && <rect x={38 - width} y={38 - height} width={width + 4} height={height + 4} rx={(height + 4) / 2} fill="black" />}
          {upperBadge && <rect x={22} y={-2} width={20} height={20} rx={10} fill="black" />}
        </mask>
        {focused && <use href={`#${id}-shape`} className="blob_focusStroke" />}
        <foreignObject width={40} height={40} mask={`url(#${id})`}>{children}</foreignObject>
      </svg>
      {(count > 0 || badge) && <div className="blob_lowerBadge">{badge || <Badge count={count} lowImportance={lowImportance} />}</div>}
      {upperBadge && <div className="blob_upperBadge">{upperBadge}</div>}
    </div>
  );
}

export function GuildPill({ selected = false, unread = false, hovered = false }: { selected?: boolean; unread?: boolean; hovered?: boolean }) {
  return <div className="pill_wrapper pill_overlay" aria-hidden><span className={cx("pill_item", (selected || unread || hovered) && "pill_visible", hovered && "pill_hovered", selected && "pill_selected")} /></div>;
}

export const folderStyle = (color: number | null): CSSProperties => color == null ? {} : { "--custom-folder-color": `#${color.toString(16).padStart(6, "0")}` } as CSSProperties;
