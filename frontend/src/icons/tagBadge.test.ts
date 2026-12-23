import { createElement, Fragment } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { TagBadge } from './TagBadge';

function render(badge: number, primary?: string | null, secondary?: string | null) {
  return renderToStaticMarkup(createElement(TagBadge, { badge, size: 32, primary, secondary }));
}

function fills(markup: string) {
  return Array.from(markup.matchAll(/<path [^>]*fill="([^"]+)"/g), (match) => match[1]);
}

test('all 41 desktop badges including legacy IDs preserve their ordered path layers', () => {
  const counts = [16, 8, 16, 21, 9, 13, 11, 7, 11, 24, 37, 7, 20, 16, 19, 17, 8, 11, 21, 20, 22,
    33, 26, 38, 34, 43, 40, 33, 38, 35, 24, 6, 9, 10, 8, 8, 7, 8, 5, 6, 8];
  for (const [id, count] of counts.entries()) {
    const svg = render(id);
    expect(svg).toContain('aria-hidden="true"');
    expect(svg).toContain('width="32" height="32" viewBox="0 0 16 16"');
    expect(fills(svg), `badge ${id}`).toHaveLength(count);
  }
  expect(render(3)).toContain('d="M11 12v-2h-1V9H6v1H5v2H4v3h8v-3h-1Z"');
  expect(render(1)).toContain('opacity=".5"');
  expect(render(21)).toContain('fill-rule="evenodd" clip-rule="evenodd"');
  for (const unknown of [-1, 0.1, 41, NaN]) expect(render(unknown)).toBe('');
});

test('tints use weighted chroma luminance independently, preserving constants and null defaults', () => {
  expect(fills(render(0, null, null)).slice(0, 7)).toEqual(['#d1cdd5', '#ffe361', '#ffe361', '#000', '#847d8b', '#000', '#ffb84b']);
  expect(fills(render(0, '#ff1c90', '#ff7fc0'))).toEqual([
    '#ffdaed', '#ff72ba', '#ff72ba', '#000', '#e673ad', '#000', '#bd156b', '#000',
    '#e673ad', '#fff5fa', '#bd156b', '#000', '#ffb3da', '#fff5fa', '#e673ad', '#ffb3da',
  ]);
  expect(fills(render(1, '#8a43ff', '#ffff00'))).toEqual([
    '#a974ff', '#000', '#7539d8', '#000', '#f9f5ff', '#fff', '#f9f5ff', '#7539d8',
  ]);
  expect(fills(render(19, null, '#32839a')).at(-1)).toBe('#5095a9');
  expect(fills(render(40, '#000')).slice(3, 5)).toEqual(['#c6c6c6', '#adadad']);
  expect(fills(render(40, '#ffffff')).slice(3, 5)).toEqual(['#e9e9e9', '#c9c9c9']);
});

test('gradient paints and clipping stay local to each instance', () => {
  const badges = [12, 12, 21, 21].map((badge, key) => createElement(TagBadge, {
    key, badge, size: 12, primary: '#ff1c90', secondary: '#ff7fc0',
  }));
  const html = renderToStaticMarkup(createElement(Fragment, null, ...badges));
  const ids = Array.from(html.matchAll(/ id="([^"]+)"/g), (m) => m[1]);
  expect(new Set(ids).size).toBe(4);
  expect(Array.from(html.matchAll(/url\(#([^)]+)\)/g), (m) => m[1])).toEqual(ids);
  expect(html).toContain('stop-color="#ff6fb8" offset="30%"');
  expect(html).toContain('stop-color="#ff96cc" offset="70%"');
});

test('untrusted tint strings become black, not SVG attributes or paint servers', () => {
  const input = render(0, 'url(https://example.invalid/x)', '"><script>alert(1)</script>');
  expect(input).not.toMatch(/url\(|example|script|alert/);
  expect(new Set(fills(input))).toEqual(new Set(['#000000', '#000']));
});
