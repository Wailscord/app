export const MOSAIC_MAX_WIDTH = 550;
export const MOSAIC_MAX_HEIGHT = 350;
const GAP = 4;

export interface Size {
  width: number;
  height: number;
}

export function fitSize({ width, height, maxWidth, maxHeight, minWidth = 0, minHeight = 0 }: Size & {
  maxWidth: number;
  maxHeight: number;
  minWidth?: number;
  minHeight?: number;
}): Size {
  if (width === maxWidth && height === maxHeight) return { width, height };
  const r1 = width > maxWidth ? maxWidth / width : 1;
  let w = Math.max(Math.round(width * r1), minWidth);
  let h = Math.max(Math.round(height * r1), minHeight);
  const r2 = h > maxHeight ? maxHeight / h : 1;
  w = Math.max(Math.round(w * r2), minWidth);
  h = Math.max(Math.round(h * r2), minHeight);
  return { width: w, height: h };
}

export function fitRatio({ width, height, maxWidth, maxHeight }: Size & { maxWidth: number; maxHeight: number }): number {
  const a = width > maxWidth ? maxWidth / width : 1;
  const h = Math.round(height * a);
  const b = h > maxHeight ? maxHeight / h : 1;
  return Math.min(a * b, 1);
}

export function coverRatio({ width, height, maxWidth, maxHeight }: Size & { maxWidth: number; maxHeight: number }): number {
  return width === height ? 1 : Math.min(Math.max(maxWidth / width, maxHeight / height), 1);
}

export type MosaicGrid = "single" | "oneByOne" | "oneByTwo" | "oneByTwoThree" | "twoByTwo" | "threeByThree";

export interface MosaicCell {
  index: number;
  maxWidth: number;
  maxHeight: number;
  gridItem: boolean;
}

export interface MosaicBlock {
  grid: MosaicGrid;
  cells: MosaicCell[];
}

const cell = (index: number, maxWidth: number, maxHeight: number, gridItem = false): MosaicCell => ({ index, maxWidth, maxHeight, gridItem });

export function mosaicLayout(count: number, maxWidth = MOSAIC_MAX_WIDTH): MosaicBlock[] {
  const half = Math.round((maxWidth - GAP) / 2);
  const third = Math.round((maxWidth - 2 * GAP) / 3);
  const row = (start: number, n: number): MosaicBlock =>
    n === 1
      ? { grid: "oneByOne", cells: [cell(start, maxWidth, MOSAIC_MAX_HEIGHT)] }
      : { grid: "oneByTwo", cells: [cell(start, half, half), cell(start + 1, half, half)] };
  const grid = (start: number, n: number): MosaicBlock => ({
    grid: "threeByThree",
    cells: Array.from({ length: n }, (_, i) => cell(start + i, third, third, true)),
  });
  switch (count) {
    case 0:
      return [];
    case 1:
      return [{ grid: "single", cells: [cell(0, maxWidth, MOSAIC_MAX_HEIGHT)] }];
    case 2:
      return [row(0, 2)];
    case 3: {
      const solo = Math.round((2 * (maxWidth - GAP)) / 3);
      return [{ grid: "oneByTwoThree", cells: [cell(0, solo, MOSAIC_MAX_HEIGHT), cell(1, solo / 2, 173), cell(2, solo / 2, 173)] }];
    }
    case 4:
      return [{ grid: "twoByTwo", cells: [0, 1, 2, 3].map((i) => cell(i, half, 173, true)) }];
  }
  const rest = count % 3;
  return rest === 0 ? [grid(0, count)] : [row(0, rest), grid(rest, count - rest)];
}

export type MediaKind = "IMAGE" | "VIDEO" | "CLIP" | "AUDIO" | "PLAINTEXT_PREVIEW" | "OTHER" | "INVALID";

const IMAGE_EXT = /\.(png|jpe?g|jfif|webp|gif|heic|heif|dng|avif)$/i;
export const VIDEO_EXT = /\.(mp4|webm|mov|qt)$/i;
const AUDIO_EXT = /\.(mp3|m4a|ogg|opus|wav|flac)$/i;
const textExtensions = new Set((
  "1c 4d SAS abnf accesslog actionscript ada adoc alan angelscript ansi apache apacheconf applescript arcade " +
  "arduino arm armasm as asc asciidoc aspectj ass atom autohotkey autoit avrasm awk axapta bash basic bat bbcode " +
  "bf bind blade bnf brainfuck c c++ cal capnp capnproto cc chaos chapel chpl cisco clj clojure cls cmake cmake.in " +
  "cmd coffee coffeescript console coq cos cpc cpp cr craftcms crm crmsh crystal cs csharp cshtml cson csp css csv " +
  "cxx cypher d dart delphi dfm diff django dns docker dockerfile dos dpr dsconfig dst dts dust dylan ebnf elixir " +
  "elm erl erlang ex extempore f90 f95 fix fortran freepascal fs fsharp gams gauss gawk gcode gdscript gemspec gf " +
  "gherkin glsl gms gn gni go godot golang golo gololang gradle graph groovy gss gyp h h++ haml handlebars haskell " +
  "haxe hbs hcl hh hpp hs html html.handlebars html.hbs http https hx hxx hy hylang i i7 iced iecst inform7 ini " +
  "ino instances iol irb irpf90 java javascript jinja jolie js json jsonc jsp jsx julia julia-repl k kaos kdb " +
  "kotlin kt lasso lassoscript lazarus ldif leaf lean less lfm lisp livecodeserver livescript ln lock log lpr ls " +
  "lua mak make makefile markdown mathematica matlab mawk maxima md mel mercury mirc mizar mk mkd mkdown ml mm mma " +
  "mojolicious monkey moon moonscript mrc n1ql nawk nc never nginx nginxconf nim nimrod nix nsis obj-c obj-c++ " +
  "objc objective-c++ objectivec ocaml ocl ol openscad osascript oxygene p21 parser3 pas pascal patch pcmk perl pf " +
  "pf.conf pgsql php php3 php4 php5 php6 php7 pl plaintext plist pm podspec pony postgres postgresql powershell pp " +
  "processing profile prolog properties proto protobuf ps ps1 puppet py pycon python python-repl qml r razor " +
  "razor-cshtml rb re reasonml rebol red red-system redbol rf rib robot rpm rpm-spec rpm-specfile rs rsl rss ruby " +
  "ruleslanguage rust sas sc scad scala scheme sci scilab scl scss sh shell shexc smali smalltalk sml sol solidity " +
  "spec specfile sql srt ssa st stan stanfuncs stata step stp structured-text styl stylus subunit supercollider " +
  "svelte svg swift tao tap tcl terraform tex text tf thor thrift tk toml tp ts tsql tsx ttml twig txt typescript " +
  "unicorn-rails-log v vala vb vba vbnet vbs vbscript verilog vhdl vim vtt wl x++ x86asm xhtml xjb xl xml xpath xq " +
  "xquery xsd xsl xtlang xtm yaml yml zep zephir zone zsh"
).split(" "));

export function mediaKind(a: { filename: string; url?: string; width?: number | null; height?: number | null; proxy_url?: string; flags?: number; content_type?: string; original_content_type?: string }, inline: boolean): MediaKind {
  if ((a.content_type ?? a.original_content_type)?.startsWith("audio/")) return "AUDIO";
  const hasSize = a.width != null && a.width > 0 && a.height != null && a.height > 0;
  if (inline && hasSize) {
    if (IMAGE_EXT.test(a.filename)) return "IMAGE";
    if (VIDEO_EXT.test(a.filename) && a.proxy_url != null) return ((a.flags ?? 0) & 1) === 1 ? "CLIP" : "VIDEO";
    return "INVALID";
  }
  if (AUDIO_EXT.test(a.filename)) return "AUDIO";
  if (a.url && textExtensions.has(a.filename.slice(a.filename.lastIndexOf(".") + 1))) return "PLAINTEXT_PREVIEW";
  return "OTHER";
}

export const isVisualKind = (k: MediaKind) => k === "IMAGE" || k === "VIDEO" || k === "CLIP";
