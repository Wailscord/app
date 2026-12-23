import { useMemo } from "react";
import { cx } from "@/components/common";
import "./skeleton.css";

interface SkeletonGroup {
  lines: number[];
  usernameWidth: number;
  attachment: { width: number; height: number } | null;
}

export interface SkeletonSpec {
  groups: SkeletonGroup[];
  height: number;
  spacing: number;
}

export function makeSkeletonSpec(compact: boolean): SkeletonSpec {
  const count = compact ? 26 : 30;
  const spacing = compact ? 0 : 16;
  const groups = Array.from({ length: count }, () => ({
    lines: Array.from({ length: 1 + Math.floor(Math.random() * 4) }, () => 120 + Math.floor(Math.random() * 201)),
    usernameWidth: 3 + Math.random() * 5,
    attachment: null as SkeletonGroup["attachment"],
  }));
  const candidates = Array.from({ length: count }, (_, i) => i);
  for (let i = 0; i < Math.max(1, Math.round(count / 30 * 8)); i++) {
    const index = candidates.splice(Math.floor(Math.random() * candidates.length), 1)[0];
    groups[index].attachment = { width: 140 + Math.floor(Math.random() * 261), height: 100 + Math.floor(Math.random() * 221) };
  }
  const height = groups.reduce((sum, group) => sum + spacing + (compact ? 26 : 44)
    + (group.lines.length - 1) * (compact ? 26 : 22) + (group.attachment == null ? 0 : group.attachment.height + 6), 0);
  return { groups, spacing, height };
}

export function useSkeletonSpec(compact: boolean): SkeletonSpec {
  return useMemo(() => makeSkeletonSpec(compact), [compact]);
}

export function HistorySkeleton({ compact, spec }: { compact: boolean; spec: SkeletonSpec }) {
  return (
    <div className="historySkeleton" style={{ height: spec.height }} aria-hidden="true">
      {spec.groups.map((group, i) => (
        <div key={i} style={{ marginTop: spec.spacing }}>
          {group.lines.map((width, j) => (
            <div className={cx("messageSkeleton wrapper", compact ? "compact" : "cozy")} key={j}>
              {!compact && j === 0 && <div className="avatar" />}
              <div className="contents">
                {j === 0 && <div className="header"><span className="blob" style={{ width: `${group.usernameWidth}rem`, opacity: 0.08 }} /></div>}
                <div className="content"><span className="blob" style={{ width, opacity: 0.06 }} /></div>
              </div>
            </div>
          ))}
          {group.attachment != null && <div className={cx("messageSkeleton wrapper attachmentContainer", compact ? "compact" : "cozy")}>
            <div className="attachment" style={group.attachment} />
          </div>}
        </div>
      ))}
    </div>
  );
}
