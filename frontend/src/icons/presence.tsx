import type { CSSProperties } from 'react';

export type PresenceStatus = 'online' | 'idle' | 'dnd' | 'offline' | 'invisible' | 'streaming' | 'unknown';
export type OnlineDevice = 'mobile' | 'vr';

const STATUS_COLOR: Record<PresenceStatus, string> = {
  online: 'var(--green-new-38)',
  idle: 'var(--yellow-new-30)',
  dnd: 'var(--red-new-46)',
  streaming: 'var(--platform-twitch)',
  offline: 'var(--neutral-34)',
  invisible: 'var(--neutral-34)',
  unknown: 'var(--neutral-34)',
};

const isAway = (status: PresenceStatus) => status === 'offline' || status === 'invisible' || status === 'unknown';

function statusMask(status: PresenceStatus, device?: OnlineDevice): string {
  if (device && !isAway(status)) return `svg-mask-status-online-${device}`;
  switch (status) {
    case 'idle':
      return 'svg-mask-status-idle';
    case 'dnd':
      return 'svg-mask-status-dnd';
    case 'streaming':
      return 'svg-mask-status-streaming';
    case 'offline':
    case 'invisible':
    case 'unknown':
      return 'svg-mask-status-offline';
    case 'online':
      return 'svg-mask-status-online';
  }
}

export function statusSize(size: number, status: PresenceStatus, device?: OnlineDevice) {
  if (device === 'vr' && !isAway(status)) return { width: 1.5 * size, height: size };
  if (device === 'mobile' && !isAway(status)) return { width: size, height: 1.5 * size };
  return { width: size, height: size };
}

type StatusIndicatorProps = {
  status: PresenceStatus;
  device?: OnlineDevice;
  size?: number;
  color?: string;
  className?: string;
  style?: CSSProperties;
};

export function StatusIndicator({ status, device, size = 8, color, className, style }: StatusIndicatorProps) {
  const { width, height } = statusSize(size, status, device);
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className={className} style={style} aria-hidden>
      <rect width={width} height={height} fill={color ?? STATUS_COLOR[status]} mask={`url(#${statusMask(status, device)})`} />
    </svg>
  );
}
