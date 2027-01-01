import { useRef, type MouseEvent, type ReactNode } from "react";
import { Button, Popout, Text, TextInput, Tooltip } from "@/components/common";
import { t } from "@/i18n";
import {
  ArrowSmallLeftIcon, CheckmarkLargeIcon, CropIcon, ImagePlusIcon, LettersIcon, MobilePhoneIcon, MoreHorizontalIcon, PencilIcon, RetryIcon, ScreenIcon,
  StarIcon, StarOutlineIcon, TrashIcon, TvIcon,
} from "@/icons";
import { hexToInt } from "@/utils";
import { formatDate } from "@/utils/dates";
import { formatFileSize } from "@/utils/filesize";
import { perceivedBrightness, rgbHex } from "@/utils/profileColors";
import { ColorControls } from "@/views/settings/ProfileColorSettings";
import { clipName } from "./browse";
import { confirmDelete } from "./ClipActions";
import { ClipStill } from "./ClipStill";
import { openClipMenu } from "./ClipMenu";
import type { ClipEdits, ClipTrack } from "./editing";
import { toggleClipFavorite, type ClipSession, type LocalClip } from "./library";

type TextTrack = Extract<ClipTrack, { type: "text" }>;
type ImageTrack = Extract<ClipTrack, { type: "image" }>;

interface Props {
  owner: ClipSession; clip: LocalClip; edits: ClipEdits;
  selection: string; select(value: string): void;
  change(value: ClipEdits): void;
  image(file: File, replace?: ImageTrack): void;
  reset(): void;
  share(): void;
  picking?: boolean;
  actions: ReactNode;
}

const TEXT_SIZES = [{ value: 0.04, label: "zYVcjp" }, { value: 0.06, label: "LGX80j" }, { value: 0.09, label: "sa6Q0q" }] as const;
const strokes = [{ value: "none", label: "tYuPp+" }, { value: "small", label: "42Skzz" }, { value: "medium", label: "Ujlm+F" }, { value: "large", label: "lT4Cq2" }] as const;
const shadows = [{ value: "none", label: "IqUUKg" }, { value: "small", label: "VearyN" }, { value: "medium", label: "AJsDsD" }, { value: "large", label: "k5w7Jy" }] as const;
const crops = [
  { value: "original", label: "CujCES", icon: ScreenIcon }, { value: "9:16", label: "34PW6m", icon: MobilePhoneIcon }, { value: "16:9", label: "ywAdnD", icon: TvIcon },
] as const;
const textColors = ["#fe6e0d", "#ffe047", "#35ed7e", "#5865f2", "#ff4cd2"];
const shadowColors = ["#000000", "#ffffff", "#fe6e0d", "#5865f2", "#ff4cd2"];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <div className="clipSetting" role="group" aria-label={title}><Text variant="body-sm/semibold" color="text-subtle">{title}</Text>{children}</div>;
}

interface PresetProps<T> {
  title: string; value: T; change(value: T): void; columns?: number;
  options: readonly { value: T; label: Parameters<typeof t>[0]; icon?: typeof TvIcon }[];
}

function Presets<T extends string | number>({ title, value, change, options, columns = 3 }: PresetProps<T>) {
  return <Section title={title}><div className="clipPresets" style={{ gridTemplateColumns: `repeat(${columns}, 1fr)` }}>
    {options.map(({ value: option, label, icon: Icon }) => <button type="button" key={option} className="wc-focus-ring" aria-pressed={option === value} onClick={() => change(option)}>
      {Icon && <Icon size="md" />}<Text variant={Icon ? "body-xs/medium" : "body-sm/medium"}>{t(label)}</Text>
    </button>)}
  </div></Section>;
}

function Colors({ title, value, initial, colors, change }: { title: string; value: string; initial: string; colors: readonly string[]; change(value: string): void }) {
  const custom = value !== initial && !colors.includes(value);
  const check = <CheckmarkLargeIcon size="xs" color={perceivedBrightness(hexToInt(value)) < 204 ? "white" : "black"} />;
  return <Section title={title}><div className="clipColors">
    <button type="button" className="wc-focus-ring" aria-label={t("bBvAEH")} aria-pressed={value === initial} style={{ backgroundColor: initial }} onClick={() => change(initial)}>{value === initial && check}</button>
    <Popout position="bottom" renderPopout={({ closePopout }) => <div className="profileColorPicker" role="dialog" aria-label={t("WTqQ5e")}>
      <ColorControls color={hexToInt(value)} onChange={(color) => change(rgbHex(color))} close={closePopout} />
    </div>}>
      <button type="button" className="clipCustomColor wc-focus-ring" aria-label={t("FHBa/1")} aria-haspopup="dialog" aria-pressed={custom}
        style={{ backgroundColor: custom ? value : undefined }}>{custom ? check : <PencilIcon size="xs" color="currentColor" />}</button>
    </Popout>
    {colors.filter((color) => color !== initial).map((color) => <button type="button" key={color} className="wc-focus-ring" aria-label={color} aria-pressed={color === value}
      style={{ backgroundColor: color }} onClick={() => change(color)}>{color === value && check}</button>)}
  </div></Section>;
}

function TextPanel({ track, set }: { track: TextTrack; set(value: TextTrack): void }) {
  return <>
    <Text variant="body-md/semibold">{t("GtvDbf")}</Text>
    <Section title={t("R/JN4b")}><TextInput autoFocus aria-label={t("R/JN4b")} maxLength={500} value={track.text}
      onFocus={event => event.currentTarget.select()} onChange={text => set({ ...track, text })} /></Section>
    <Presets title={t("4eAE08")} value={track.fontSize} options={TEXT_SIZES} change={fontSize => set({ ...track, fontSize })} />
    <Colors title={t("9oleCI")} value={track.color} initial="#ffffff" colors={textColors} change={color => set({ ...track, color })} />
    <Presets title={t("huZ6Mm")} value={track.strokeWidth} options={strokes} change={strokeWidth => set({ ...track, strokeWidth })} />
    {track.strokeWidth !== "none" && <Colors title={t("iQZQyA")} value={track.strokeColor} initial="#000000" colors={textColors}
      change={strokeColor => set({ ...track, strokeColor })} />}
  </>;
}

function ImagePanel({ track, replace, set }: { track: ImageTrack; replace(): void; set(value: ImageTrack): void }) {
  return <>
    <Text variant="body-md/semibold">{t("S0ODmT")}</Text>
    <div className="clipSetting">
      <div className="clipCard"><img src={track.src} width={40} height={40} alt="" /><Text variant="body-sm/medium" lineClamp={1}>{track.fileName || t("heHHUW")}</Text></div>
      <Button variant="secondary" fullWidth icon={ImagePlusIcon} onClick={replace}>{t("wR5R9w")}</Button>
    </div>
    <Presets title={t("/v2zZ+")} columns={2} value={track.shadow} options={shadows} change={shadow => set({ ...track, shadow })} />
    {track.shadow !== "none" && <Colors title={t("P5dSl0")} value={track.shadowColor ?? "#000000"} initial="#000000" colors={shadowColors}
      change={shadowColor => set({ ...track, shadowColor })} />}
  </>;
}

export function newTrack(edits: ClipEdits) {
  return { id: crypto.randomUUID(), x: 0.5, y: 0.5, rotation: 0, startMs: edits.startMs, endMs: edits.endMs };
}

function ToolPanel({ back, children, footer }: { back(): void; children: ReactNode; footer: ReactNode }) {
  return <>
    <header><Button variant="secondary" size="small" icon={ArrowSmallLeftIcon} onClick={back}>{t("7yBrfD")}</Button></header>
    <div className="clipToolBody thinScroller">{children}</div>
    <footer>{footer}</footer>
  </>;
}

function ClipInfo({ owner, clip, edits, select, change, reset, share, picking, actions, pick }: Props & { pick(): void }) {
  const favorite = t(clip.isFavorite ? "IZsalP" : "ihBfyA");
  const full = edits.tracks.length >= 20;
  function text() {
    const item: TextTrack = { ...newTrack(edits), type: "text", text: t("WvkbtB"), color: "#ffffff", fontSize: 0.06,
      strokeColor: "#000000", strokeWidth: "none" };
    change({ ...edits, tracks: [...edits.tracks, item] });
    select(item.id);
  }
  const menu = (event: MouseEvent) => openClipMenu(event, clip, { share, picking });
  return <>
    <header>
      <Tooltip text={favorite} position="bottom"><Button variant="icon-only" size="small" icon={clip.isFavorite ? StarIcon : StarOutlineIcon} aria-label={favorite}
        aria-pressed={!!clip.isFavorite} onClick={() => toggleClipFavorite([clip])} /></Tooltip>
      <Tooltip text={t("oyYWHE")} position="bottom"><Button variant="icon-only" size="small" icon={TrashIcon} aria-label={t("oyYWHE")} onClick={() => confirmDelete([clip])} /></Tooltip>
      <Tooltip text={t("PdRCRg")} position="bottom"><Button variant="icon-only" size="small" icon={MoreHorizontalIcon} aria-label={t("PdRCRg")} aria-haspopup="menu" onClick={menu} /></Tooltip>
    </header>
    <div className="clipToolBody thinScroller">
      <Section title={t("JrcRaE")}><div className="clipCard">
        <ClipStill owner={owner} clip={clip} />
        <div><Text lineClamp={1} variant="body-sm/medium">{clipName(clip)}</Text>
          <Text variant="body-xs/normal" color="text-muted">{formatDate(clip.createdAt, "L LT")} &middot; {formatFileSize(clip.size)}</Text></div>
      </div></Section>
      <Section title={t("FmXxW6")}>
        <Button variant="secondary" fullWidth icon={CropIcon} onClick={() => select("crop")}>{t("RiEyiS")}</Button>
        <Button variant="secondary" fullWidth icon={LettersIcon} disabled={full} onClick={text}>{t("zSN9vp")}</Button>
        <Button variant="secondary" fullWidth icon={ImagePlusIcon} disabled={full} onClick={pick}>{t("iFo3gj")}</Button>
        <Button variant="secondary" fullWidth icon={RetryIcon} onClick={reset}>{t("XdZS9I")}</Button>
      </Section>
    </div>
    <footer>{actions}</footer>
  </>;
}

export function ClipTools(props: Props) {
  const { selection, select, change, image, edits } = props;
  const input = useRef<HTMLInputElement>(null);
  const track = edits.tracks.find(item => item.id === selection);
  const pick = () => input.current?.click(), back = () => select("");
  const set = (next: ClipTrack) => change({ ...edits, tracks: edits.tracks.map(item => item === track ? next : item) });
  return <aside className="clipTools">
    <input ref={input} hidden type="file" accept="image/png,image/jpeg,image/webp" onChange={event => {
      const file = event.target.files?.[0];
      event.target.value = "";
      if (file) image(file, track?.type === "image" ? track : undefined);
    }} />
    {track ? <ToolPanel key={track.id} back={back} footer={<Button variant="secondary" fullWidth icon={TrashIcon} onClick={() => {
      change({ ...edits, tracks: edits.tracks.filter(item => item !== track) });
      back();
    }}>{t(track.type === "text" ? "LYpz7y" : "ytiENm")}</Button>}>
      {track.type === "text" ? <TextPanel track={track} set={set} /> : <ImagePanel track={track} set={set} replace={pick} />}
    </ToolPanel> : selection === "crop" ? <ToolPanel back={back} footer={<Button variant="secondary" fullWidth icon={RetryIcon}
      onClick={() => change({ ...edits, crop: "original" })}>{t("XdZS9I")}</Button>}>
      <Text variant="body-md/semibold">{t("1TOrU3")}</Text>
      <Presets title={t("r15Wrn")} value={edits.crop} options={crops} change={crop => change({ ...edits, crop })} />
    </ToolPanel> : <ClipInfo {...props} pick={pick} />}
  </aside>;
}
