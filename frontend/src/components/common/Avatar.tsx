import { Part } from "@/extensions/Part";
import { StatusIndicator, statusSize, type OnlineDevice, type PresenceStatus } from "@/icons";
import { t, type MessageKey } from "@/i18n";
import { proxied } from "@/platform/native";
import { cx } from "./cx";
import { WindowImage } from "./WindowImage";
import "./avatar.css";

export type AvatarSize = 16 | 20 | 24 | 32 | 40 | 44 | 48 | 56 | 72 | 80 | 96 | 120;
export type AvatarStatus = "online" | "idle" | "dnd" | "offline" | "streaming";

const SPECS: Record<AvatarSize, { status: number; stroke: number; offset: number }> = {
  16: { status: 6, stroke: 2, offset: 0 },
  20: { status: 6, stroke: 2, offset: 0 },
  24: { status: 8, stroke: 3, offset: 0 },
  32: { status: 10, stroke: 3, offset: 0 },
  40: { status: 12, stroke: 4, offset: 0 },
  44: { status: 12, stroke: 4, offset: 0 },
  48: { status: 12, stroke: 4, offset: 0 },
  56: { status: 14, stroke: 4, offset: 2 },
  72: { status: 16, stroke: 6, offset: 4 },
  80: { status: 16, stroke: 6, offset: 4 },
  96: { status: 20, stroke: 8, offset: 6 },
  120: { status: 24, stroke: 8, offset: 8 },
};

export interface AvatarProps {
  src: string | null | undefined;
  size?: AvatarSize;
  status?: AvatarStatus | null;
  device?: OnlineDevice;
  decoration?: string | null;
  "aria-label"?: string;
  "aria-hidden"?: boolean;
  className?: string;
  onClick?: () => void;
}

const STATUS_LABEL: Record<AvatarStatus, MessageKey> = { online: "WbGtnH", idle: "qWbtVU", dnd: "jaNpQH", offline: "Vv0abJ", streaming: "XKYej5" };

export function statusLabel(status: AvatarStatus, device?: OnlineDevice): string {
  if (status !== "online" || !device) return t(STATUS_LABEL[status]);
  return t(device === "vr" ? "SWnU0R" : "9hghLD");
}

export function Avatar({ src, size = 40, status, device, decoration, className, onClick, ...aria }: AvatarProps) {
  const spec = SPECS[size];
  const shape = device && status !== "offline" ? device : "round";
  const mask = status == null ? "svg-mask-avatar-default" : `svg-mask-avatar-status-${shape}-${size}`;
  const dot = status == null ? null : statusSize(spec.status, status as PresenceStatus, device);
  const label = aria["aria-label"] == null ? undefined : status == null ? aria["aria-label"] : t("/6mw10", { label: aria["aria-label"], status: statusLabel(status, device) });
  const decoSize = size * 1.2;
  return (
    <div
      className={cx("avatarWrapper", onClick != null && "avatarPointer", className)}
      style={{ width: size, height: size }}
      role={onClick != null ? "button" : "img"}
      tabIndex={onClick != null ? 0 : undefined}
      aria-label={label}
      aria-hidden={aria["aria-hidden"]}
      onClick={onClick}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="avatarMask avatarSvg" aria-hidden>
        <foreignObject x={0} y={0} width={size} height={size} mask={`url(#${mask})`}>
          <div className="avatarStack">
            <WindowImage src={proxied(src)} alt=" " className="avatarImage" aria-hidden />
          </div>
        </foreignObject>
        {status != null && dot != null && (
          <g transform={`translate(${size - dot.width - spec.offset} ${size - dot.height - spec.offset})`}>
            <StatusIndicator status={status as PresenceStatus} device={device} size={spec.status} />
          </g>
        )}
      </svg>
      {decoration != null && (
        <Part name="user.avatarDecoration"><svg width={decoSize} height={decoSize} viewBox={`0 0 ${decoSize} ${decoSize}`} className="avatarDecoration" aria-hidden>
          <foreignObject x={0} y={0} width={decoSize} height={decoSize} mask={status == null ? undefined : `url(#svg-mask-avatar-decoration-status-${shape}-${size})`}>
            <WindowImage className="avatarDecorationImage" src={proxied(decoration)} alt=" " aria-hidden />
          </foreignObject>
        </svg></Part>
      )}
    </div>
  );
}
