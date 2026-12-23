import { useRef, type ReactNode } from "react";
import { Button, Text } from "@/components/common";
import { t } from "@/i18n";
import { ChevronSmallLeftIcon, ImageIcon, TextIcon } from "@/icons";
import { formatDate } from "@/utils/dates";
import { formatFileSize } from "@/utils/filesize";
import { clipName } from "./browse";
import type { ClipEdits, ClipTrack } from "./editing";
import type { LocalClip } from "./library";

type TextTrack = Extract<ClipTrack, { type: "text" }>;
type ImageTrack = Extract<ClipTrack, { type: "image" }>;

interface Props {
  clip: LocalClip; edits: ClipEdits; duration: number;
  selection: string; select(value: string): void;
  change(value: ClipEdits): void;
  image(file: File, replace?: ImageTrack): void;
  reset(): void;
}

function Label({ text, children }: { text: string; children: ReactNode }) {
  return <label className="clipSetting body-sm/medium">{text}{children}</label>;
}

function imageName(track: ImageTrack) { return track.fileName || t("heHHUW"); }

const TEXT_SIZES = [{ value: 0.04, label: "zYVcjp" }, { value: 0.06, label: "LGX80j" }, { value: 0.09, label: "sa6Q0q" }] as const;
const weights = ["none", "small", "medium", "large"] as const;
const strokeNames = ["tYuPp+", "42Skzz", "Ujlm+F", "lT4Cq2"] as const;
const shadowNames = ["IqUUKg", "VearyN", "AJsDsD", "k5w7Jy"] as const;

function TextPanel({ track, set }: { track: TextTrack; set(value: TextTrack): void }) {
  return <>
    <Label text={t("R/JN4b")}><textarea rows={3} maxLength={500} value={track.text} autoFocus onFocus={event => event.currentTarget.select()}
      onChange={event => set({ ...track, text: event.target.value })} /></Label>
    <div className="clipSetting body-sm/medium" role="group" aria-label={t("4eAE08")}>{t("4eAE08")}<div className="clipTextSizes">
      {TEXT_SIZES.map(({ value, label }) => <Button key={value} size="small" variant={track.fontSize === value ? "brand" : "secondary"}
        aria-pressed={track.fontSize === value} onClick={() => set({ ...track, fontSize: value })}>{t(label)}</Button>)}
    </div></div>
    <Label text={t("9oleCI")}><input type="color" value={track.color} onChange={event => set({ ...track, color: event.target.value })} /></Label>
    <Label text={t("huZ6Mm")}><select value={track.strokeWidth} onChange={event => set({ ...track, strokeWidth: weights[event.target.selectedIndex] })}>
      {weights.map((weight, i) => <option value={weight} key={weight}>{t(strokeNames[i])}</option>)}
    </select></Label>
    {track.strokeWidth !== "none" && <Label text={t("iQZQyA")}><input type="color" value={track.strokeColor}
      onChange={event => set({ ...track, strokeColor: event.target.value })} /></Label>}
  </>;
}

function ImagePanel({ track, replace, set }: { track: ImageTrack; replace(): void; set(value: ImageTrack): void }) {
  return <>
    <Text variant="body-sm/medium" lineClamp={1}>{imageName(track)}</Text>
    <Button size="small" variant="secondary" onClick={replace}>{t("wR5R9w")}</Button>
    <Label text={t("4eAE08")}><input type="range" min={1} max={100} value={track.width * 100}
      onChange={event => set({ ...track, width: event.target.valueAsNumber / 100 })} /></Label>
    <Label text={t("/v2zZ+")}><select value={track.shadow} onChange={event => set({ ...track, shadow: weights[event.target.selectedIndex] })}>
      {weights.map((weight, i) => <option value={weight} key={weight}>{t(shadowNames[i])}</option>)}
    </select></Label>
    {track.shadow !== "none" && <Label text={t("P5dSl0")}><input type="color" value={track.shadowColor ?? "#000000"}
      onChange={event => set({ ...track, shadowColor: event.target.value })} /></Label>}
  </>;
}

function TrackPanel({ track, edits, change, duration, select, replace }: Props & { track: ClipTrack; replace(): void }) {
  const set = (next: ClipTrack) => change({ ...edits, tracks: edits.tracks.map(item => item === track ? next : item) });
  const remove = () => { change({ ...edits, tracks: edits.tracks.filter(item => item !== track) }); select(""); };
  return <>
    <Text variant="body-md/semibold">{t(track.type === "text" ? "GtvDbf" : "S0ODmT")}</Text>
    {track.type === "text" ? <TextPanel track={track} set={set} /> : <ImagePanel track={track} set={set} replace={replace} />}
    <Label text={t("E36Wd4")}><input type="range" min={-360} max={360} step={15} value={track.rotation}
      onChange={event => set({ ...track, rotation: event.target.valueAsNumber })} /></Label>
    {(["x", "y"] as const).map(axis => <Label text={axis.toUpperCase()} key={axis}>
      <input type="range" min={0} max={100} value={track[axis] * 100} onChange={event => set({ ...track, [axis]: event.target.valueAsNumber / 100 })} />
    </Label>)}
    <Label text={t("+BTvw8")}><input type="range" min={0} max={duration} value={track.startMs} aria-valuetext={`${track.startMs} ms`}
      onChange={event => set({ ...track, startMs: Math.min(event.target.valueAsNumber, track.endMs - 1) })} /></Label>
    <Label text={t("bBgBYo")}><input type="range" min={0} max={duration} value={track.endMs} aria-valuetext={`${track.endMs} ms`}
      onChange={event => set({ ...track, endMs: Math.max(event.target.valueAsNumber, track.startMs + 1) })} /></Label>
    <Button variant="critical-secondary" size="small" onClick={remove}>{t(track.type === "text" ? "LYpz7y" : "ytiENm")}</Button>
  </>;
}

const crops = { original: "CujCES", "16:9": "ywAdnD", "9:16": "34PW6m" } as const;

export function newTrack(edits: ClipEdits) {
  return { id: crypto.randomUUID(), x: 0.5, y: 0.5, rotation: 0, startMs: edits.startMs, endMs: edits.endMs };
}

export function ClipTools(props: Props) {
  const { clip, selection, select, change, image, edits, reset } = props;
  const input = useRef<HTMLInputElement>(null);
  const track = edits.tracks.find(item => item.id === selection);
  const full = edits.tracks.length >= 20;
  function text() {
    const item: TextTrack = { ...newTrack(edits), type: "text", text: t("WvkbtB"), color: "#ffffff", fontSize: 0.06,
      strokeColor: "#000000", strokeWidth: "none" };
    change({ ...edits, tracks: [...edits.tracks, item] });
    select(item.id);
  }
  return <aside className="clipTools thinScroller">
    <input ref={input} hidden type="file" accept="image/png,image/jpeg,image/webp" onChange={event => {
      const file = event.target.files?.[0];
      event.target.value = "";
      if (file) image(file, track?.type === "image" ? track : undefined);
    }} />
    {selection && <Button variant="secondary" size="small" icon={ChevronSmallLeftIcon} onClick={() => select("")}>{t("7yBrfD")}</Button>}
    {track ? <TrackPanel key={track.id} {...props} track={track} replace={() => input.current?.click()} /> : selection === "crop" ? <>
      <Text variant="body-md/semibold">{t("1TOrU3")}</Text>
      <Text variant="body-sm/medium" color="text-muted">{t("r15Wrn")}</Text>
      {Object.entries(crops).map(([crop, key]) => <Button key={crop} variant={edits.crop === crop ? "brand" : "secondary"}
        aria-pressed={edits.crop === crop} onClick={() => change({ ...edits, crop: crop as ClipEdits["crop"] })}>{t(key)}</Button>)}
    </> : <>
      <Text variant="body-md/semibold">{t("JrcRaE")}</Text>
      <div>
        <Text lineClamp={2} variant="body-sm/semibold">{clipName(clip)}</Text>
        {clip.applicationName && <Text variant="body-sm/medium" color="text-muted">{clip.applicationName}</Text>}
        <Text variant="body-sm/normal" color="text-muted">{formatDate(clip.createdAt, "L LT")} &middot; {formatFileSize(clip.size)}</Text>
      </div>
      <Text variant="body-md/semibold">{t("FmXxW6")}</Text>
      <Button variant="secondary" onClick={() => select("crop")}>{t("RiEyiS")}</Button>
      <Button variant="secondary" icon={TextIcon} disabled={full} onClick={text}>{t("zSN9vp")}</Button>
      <Button variant="secondary" icon={ImageIcon} disabled={full} onClick={() => input.current?.click()}>{t("iFo3gj")}</Button>
      <Button variant="secondary" size="small" onClick={reset}>{t("XdZS9I")}</Button>
    </>}
  </aside>;
}
