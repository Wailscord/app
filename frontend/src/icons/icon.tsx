import type { FC, ReactNode, SVGProps } from 'react';

export type IconSize = 'xxs' | 'xs' | 'sm' | 'refresh_sm' | 'md' | 'lg' | 'custom' | number;

export type IconProps = Omit<SVGProps<SVGSVGElement>, 'color' | 'width' | 'height'> & {
  size?: IconSize;
  width?: number | string;
  height?: number | string;
  color?: string;
  colorClass?: string;
};

interface Paint {
  color: string;
  colorClass: string;
}

const SIZES = {
  xxs: 12,
  xs: 16,
  sm: 18,
  refresh_sm: 20,
  md: 24,
  lg: 32,
};

export function iconSize(size: IconSize, width?: number | string, height?: number | string) {
  if (size === 'custom') return { width, height };
  const px = typeof size === 'number' ? size : SIZES[size];
  return { width: px, height: px };
}

export function a11y<T extends { 'aria-label'?: string; 'aria-hidden'?: boolean | 'true' | 'false'; role?: string }>(props: T): T {
  return { ...props, 'aria-hidden': props['aria-hidden'] ?? props['aria-label'] == null, role: props.role ?? 'img' };
}

function frame({ size = 'md', color = 'currentColor', colorClass = '', width, height, ...rest }: IconProps, draw: (paint: Paint) => ReactNode) {
  return (
    <svg {...a11y(rest)} xmlns="http://www.w3.org/2000/svg" {...iconSize(size, width, height)} fill="none" viewBox="0 0 24 24">
      {draw({ color, colorClass })}
    </svg>
  );
}

export function icon(draw: (paint: Paint) => ReactNode): FC<IconProps> {
  return (props) => frame(props, draw);
}

export function layeredIcon<P extends Record<string, string>>(defaults: P, draw: (paint: Paint & P) => ReactNode): FC<IconProps & Partial<P>> {
  return (props) => {
    const paint = { ...defaults };
    const rest: IconProps = { ...props };
    for (const key of Object.keys(defaults)) {
      if (props[key] !== undefined) Object.assign(paint, { [key]: props[key] });
      Reflect.deleteProperty(rest, key);
    }
    return frame(rest, (base) => draw({ ...base, ...paint }));
  };
}
