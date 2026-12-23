import { memo, useId } from 'react';
import { rgbHex } from '@/utils/profileColors';
import { tagBadgeArt } from './tagBadgeArt';

interface TagBadgeProps {
  badge: number;
  size: number;
  primary?: string | null;
  secondary?: string | null;
}

function linear(channel: number) {
  const value = channel / 255;
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function luminance(r: number, g: number, b: number) {
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

interface Tint {
  r: number;
  g: number;
  b: number;
  level: number;
  suffix: string;
}

function tintColor(value?: string | null): Tint | null | false {
  if (value == null) return null;
  if (!/^#?(?:[a-f\d]{3,4}|[a-f\d]{6}|[a-f\d]{8})$/i.test(value)) return false;
  let hex = value.replace(/^#/, '');
  if (hex.length <= 4) hex = hex.replaceAll(/./g, '$&$&');
  const rgb = Number.parseInt(hex.slice(0, 6), 16);
  const r = rgb >> 16, g = (rgb >> 8) & 255, b = rgb & 255;
  const alpha = hex.length === 8 ? Math.round(Number.parseInt(hex.slice(6), 16) / 255 * 100) / 100 : 1;
  const suffix = alpha < 1 ? Math.round(alpha * 255).toString(16).padStart(2, '0') : '';
  return { r, g, b, level: luminance(r, g, b), suffix };
}

function shadeAt(tint: Tint, target: number) {
  const { r, g, b, level, suffix } = tint;
  if (target === 0 || target === 1) return (target === 0 ? '#000000' : '#ffffff') + suffix;
  let low = 0, high = 1;
  for (let step = 0; ; step++) {
    const mix = (low + high) / 2;
    const scale = level > target ? mix : 1 - mix;
    const offset = level > target ? 0 : 255 * mix;
    const red = r * scale + offset, green = g * scale + offset, blue = b * scale + offset;
    const current = luminance(red, green, blue);
    if (step === 20 || Math.abs(target - current) < 1e-7) {
      return rgbHex((Math.round(red) << 16) | (Math.round(green) << 8) | Math.round(blue)) + suffix;
    }
    if (current > target) high = mix;
    else low = mix;
  }
}

export const TagBadge = memo(function TagBadge({ badge, size, primary, secondary }: TagBadgeProps) {
  const id = useId();
  const art = tagBadgeArt[badge];
  if (!Number.isInteger(badge) || !art) return null;
  const first = tintColor(primary);
  const second = art.primaryCount < art.colors.length ? tintColor(secondary) : null;
  const colors = first == null && second == null ? null : art.colors.map(([color, level, base, weight], i) => {
    const tint = i < art.primaryCount ? first : second;
    if (tint == null) return color;
    if (!tint) return '#000000';
    return shadeAt(tint, (level * base + tint.level * weight) / (base + weight));
  });
  function paint(value: number | string) {
    if (typeof value === 'number') return colors?.[value] ?? art.colors[value][0];
    return value === 'gradient' ? `url(#${id})` : value;
  }
  const paths = art.paths.map(([d, fill, attrs], i) => (
    <path key={i} d={d} fill={paint(fill)} opacity={attrs?.opacity} fillRule={attrs?.fillRule} clipRule={attrs?.clipRule} />
  ));
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
      {art.clip ? <g clipPath={`url(#${id})`}>{paths}</g> : paths}
      {art.clip && <defs><clipPath id={id}><rect width="16" height="16" fill="white" /></clipPath></defs>}
      {art.gradient && (
        <defs>
          <radialGradient id={id} cx="0.75" cy="0.5" r="1" fx="0.75" fy="0.5">
            <stop stopColor={paint(art.gradient[0])} offset="30%" />
            <stop stopColor={paint(art.gradient[1])} offset="70%" />
          </radialGradient>
        </defs>
      )}
    </svg>
  );
});
