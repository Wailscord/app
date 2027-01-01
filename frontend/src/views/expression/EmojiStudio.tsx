import { useEffect, useRef, useState } from "react";
import { Button, ContextMenu, Field, Heading, Modal, Popout, Select, Slider, Text, TextInput, Tooltip, useFieldIds, cx } from "@/components/common";
import type { Emoji } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t, tx } from "@/i18n";
import { FlipHorizontalIcon, MagnifyingGlassMinusIcon, MagnifyingGlassPlusIcon, RotateIcon, UnsendIcon, XLargeIcon } from "@/icons";
import { getGuild, useGuilds } from "@/stores";
import { createGuildEmoji, deleteGuildEmoji, emojiAlias, emojiSlots, EMOJI_MAX_KB, emojiUploadFailure, getGuildEmojiAccess } from "@/stores/actions/guildEmoji";
import { emojiURL } from "@/utils/cdn";
import { animatedImage, detectImageType, readImageData } from "@/utils/imageType";
import { openAlert } from "@/views/menus/alert";
import { openModal } from "@/views/menus/shared";
import { clampEdit, initialEdit, MAX_ZOOM, renderEmoji, STAGE, untouched, type Edit, type Size } from "./emojiStudioCrop";
import "./emojiStudio.css";

type Problem = "slots" | "size" | "resize" | "image" | "guild" | "crop" | "load" | "permission" | "rate" | "unknown";

function problemText(problem: Problem) {
  switch (problem) {
    case "slots": return t("FtKH49");
    case "size": return t("kIO9jy", { maxSize: EMOJI_MAX_KB });
    case "resize": return t("6WN/qk");
    case "image": return t("41/Kbh");
    case "guild": return t("8RCtpD");
    case "crop": return t("yoVkHN");
    case "load": return tx("xZLPcF", { $p: (children, key) => <p key={key}>{children}</p> });
    case "permission": return t("QY7ZFZ");
    case "rate": return t("4rjikl");
    default: return t("iufib1");
  }
}

function uploadProblem(error: unknown): Problem {
  const kind = emojiUploadFailure(error);
  if (kind === "slots" || kind === "animatedSlots") return "slots";
  return kind && kind !== "type" ? kind : "unknown";
}

const imageBytes = (data: string) => (data.length - data.indexOf(",") - 1) * 3 / 4;
const turn = (edit: Edit): Edit => ({ ...edit, rotation: (edit.rotation + 90) % 360 });

function useStudio(file: File, source: string) {
  const image = useRef<HTMLImageElement>(null);
  const [size, setSize] = useState<Size>();
  const [edit, setEdit] = useState(untouched);
  const [changed, setChanged] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [result, setResult] = useState<string>();
  const [problem, setProblem] = useState<Problem>();
  const animated = animatedImage(source);
  function change(next: Edit) {
    if (!size) return;
    setEdit(clampEdit(next, size, animated));
    setChanged(true);
  }
  function reset(next = size) {
    if (!next) return;
    setEdit(initialEdit(next));
    setChanged(false);
    setProblem(undefined);
  }
  useEffect(() => {
    const node = image.current;
    if (!size || !node || dragging) return;
    const controller = new AbortController(), { signal } = controller;
    async function render(node: HTMLImageElement, size: Size) {
      try {
        const data = await renderEmoji(file, node, edit, size, signal);
        if (signal.aborted) return;
        setProblem(imageBytes(data) > EMOJI_MAX_KB * 1024 ? "size" : undefined);
        setResult(data);
      } catch {
        if (!signal.aborted) setProblem("crop");
      }
    }
    void render(node, size);
    return () => controller.abort();
  }, [file, size, edit, dragging]);
  return { image, size, setSize, edit, change, reset, changed, dragging, setDragging, result, problem, setProblem, animated };
}

type Studio = ReturnType<typeof useStudio>;

function StudioStage({ studio, source, locked }: { studio: Studio; source: string; locked: boolean }) {
  const { image, size, edit, change, dragging, setDragging } = studio;
  const start = useRef<{ x: number; y: number } | null>(null);
  const scale = size ? STAGE * edit.zoom / Math.max(size.width, size.height) : 1;
  return <div className={cx("emojiStudioStage", dragging && "dragging")} onPointerDown={(event) => {
    if (locked || event.button !== 0 || !event.isPrimary) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    start.current = { x: event.clientX - edit.x, y: event.clientY - edit.y };
    setDragging(true);
  }} onPointerMove={(event) => {
    if (start.current) change({ ...edit, x: event.clientX - start.current.x, y: event.clientY - start.current.y });
  }} onLostPointerCapture={() => { start.current = null; setDragging(false); }}>
    <img ref={image} src={source} alt={t("EYR1Fa")} draggable={false} onError={() => studio.setProblem("load")}
      onLoad={({ currentTarget: { naturalWidth: width, naturalHeight: height } }) => {
        const next = { width, height };
        studio.setSize(next);
        studio.reset(next);
      }} style={size ? { width: size.width * scale, height: size.height * scale,
        transform: `translate3d(${edit.x}px, ${edit.y}px, 0) rotate(${edit.rotation}deg) scaleX(${edit.flip ? -1 : 1})` } : { opacity: 0 }} />
    {!locked && size && <div className="emojiStudioFrame">
      <Text variant="body-xs/normal" color="text-strong">{t("oBPhdN")}</Text>
    </div>}
  </div>;
}

function StudioTools({ edit, change }: Pick<Studio, "edit" | "change">) {
  const zoom = (value: number) => change({ ...edit, zoom: Math.min(MAX_ZOOM, Math.max(1, value)) });
  const tool = (label: string, icon: typeof RotateIcon, action: () => void) => <Tooltip text={label}>
    <Button variant="icon-only" size="small" icon={icon} aria-label={label} onClick={action} />
  </Tooltip>;
  return <div className="emojiStudioTools">
    <div>
      {tool(t("FEIIO9"), RotateIcon, () => change(turn(edit)))}
      {tool(t("4LRS2p"), FlipHorizontalIcon, () => change({ ...edit, flip: !edit.flip }))}
    </div>
    <div className="emojiStudioZoom">
      {tool(t("QlArhK"), MagnifyingGlassMinusIcon, () => zoom(edit.zoom - 0.025))}
      <Slider min={1} max={MAX_ZOOM} step={0.025} value={edit.zoom} onChange={zoom} aria-label={t("2hPcVJ")}
        aria-valuetext={t("GHwBy5", { percent: Math.round(edit.zoom * 100) })} />
      {tool(t("Ch32tT"), MagnifyingGlassPlusIcon, () => zoom(edit.zoom + 0.025))}
    </div>
  </div>;
}

function Previews({ src }: { src?: string }) {
  const image = (alt: string) => src ? <img src={src} alt={alt} /> : <span className="emojiStudioBlank" />;
  return <div>
    <Text variant="body-md/medium" color="text-strong">{t("JmuIb5")}</Text>
    <ul className="emojiStudioPreviews">
      <li><div className="emojiStudioReaction">{image(t("zS0K+s"))}<span>6</span></div></li>
      <li><div className="emojiStudioJumbo">{image(t("tE41+d"))}</div></li>
    </ul>
  </div>;
}

function useTargets(animated: boolean) {
  return useGuilds().flatMap((guild) => {
    if (!getGuildEmojiAccess(guild.id)?.canUpload) return [];
    const used = guild.emojis.filter((emoji) => !!emoji.animated === animated && !emoji.managed).length;
    return { guild, slots: emojiSlots(guild) - used };
  });
}

interface StudioProps {
  file: File;
  source: string;
  guildId?: string | null;
  replaces?: SavedEmoji;
  close(): void;
}
type SavedEmoji = Emoji & { id: string };

async function saveEmoji(guildId: string, name: string, image: string, replaces?: SavedEmoji) {
  const id = await createGuildEmoji(guildId, name, image);
  if (!replaces) return;
  await deleteGuildEmoji(guildId, replaces.id, id).catch((error: unknown) => {
    if (emojiUploadFailure(error) !== "rate") throw error;
    openAlert({ title: t("iufib1"), body: t("Whhv4w") });
  });
}

function EmojiStudio({ file, source, guildId, replaces, close }: StudioProps) {
  const studio = useStudio(file, source);
  const avif = source.startsWith("data:image/avif;");
  const targets = useTargets(studio.animated || avif);
  const [target, setTarget] = useState(() => replaces ? guildId : targets.find(({ guild }) => guild.id === guildId)?.guild.id);
  const [name, setName] = useState(() => replaces?.name ?? emojiAlias(file.name.replace(/\.[^.]*$/, "")));
  const [busy, setBusy] = useState(false);
  const guildField = useFieldIds();
  const chosen = targets.find(({ guild }) => guild.id === target);
  const targetProblem = replaces ? undefined : !targets.length ? "permission" : chosen && chosen.slots < 1 ? "slots" : undefined;
  const leave = () => {
    if (busy) return;
    if (!studio.changed) return close();
    openAlert({ title: t("rWQr9U"), body: t("7Aa3S7"), confirmText: t("/k52hw"), cancelText: t("4nkxA+"), variant: "danger", onConfirm: close });
  };
  async function upload() {
    if (!target) return studio.setProblem("guild");
    if (!studio.result) return studio.setProblem("image");
    setBusy(true);
    try {
      await saveEmoji(target, name, studio.result, replaces);
      showToast(t("BaxFf8", { emojiName: name, guildName: getGuild(target)?.name ?? "" }), { kind: "success" });
      close();
    } catch (error) {
      studio.setProblem(uploadProblem(error));
      setBusy(false);
    }
  }
  const title = t(replaces ? "FOYn8U" : "iMJO37");
  return <Modal aria-label={title} className="emojiStudio" size="dynamic" onClose={leave} onClosing={() => studio.changed ? (leave(), false) : undefined} dismissable={!busy}>
    <div className="emojiStudioBody">
      <div className="emojiStudioEditor">
        <StudioStage studio={studio} source={source} locked={avif || busy} />
        {avif ? <Text className="emojiStudioFixed" variant="body-sm/normal" color="text-muted">{t("AjdEvM")}</Text>
          : <StudioTools edit={studio.edit} change={studio.change} />}
        <div className="emojiStudioTitle"><Heading variant="heading-lg/medium" color="text-strong">{title}</Heading></div>
        <Button className="emojiStudioClose" variant="icon-only" icon={XLargeIcon} aria-label={t("cpT0Cq")} disabled={busy} onClick={close} />
        <Popout position="bottom" align="right" renderPopout={({ closePopout }) => <ContextMenu inline aria-label={t("vznjTl")} onClose={closePopout}
          items={[{ type: "item", id: "emoji-studio-reset", label: t("ka3Yhm"), color: "danger", action: () => studio.reset() }]} />}>
          <Button className="emojiStudioReset" variant="icon-only" icon={UnsendIcon} aria-label={t("u8IcM0")} />
        </Popout>
      </div>
      <aside className="emojiStudioSide">
        <Previews src={studio.result} />
        <TextInput label={t("m0YV7M")} placeholder={t("U2JFHZ")} required minLength={2} maxLength={32} value={name} disabled={busy}
          onChange={(value) => setName(value.replaceAll(/\W/g, ""))} />
        {!replaces && <Field ids={guildField} label={t("9uKafS")} required error={targetProblem && problemText(targetProblem)}>
          <Select aria-label={t("9uKafS")} disabled={busy || !targets.length} placeholder={t(targets.length ? "4mqeQO" : "jHpxwo")} value={target} onChange={setTarget}
            options={targets.map(({ guild, slots }) => ({ value: guild.id, label: <span className="emojiStudioTarget"><span>{guild.name}</span><span>{t("WkK72v", { count: slots })}</span></span> }))} />
        </Field>}
        <div className="emojiStudioFoot">
          {studio.problem && <Text role="alert" variant="body-sm/normal" color="text-feedback-critical">{problemText(studio.problem)}</Text>}
          <Button fullWidth submitting={busy} disabled={busy || !target || name.length < 2 || !!targetProblem || studio.problem === "size"} onClick={() => void upload()}>{t("Q7UP6F")}</Button>
        </div>
      </aside>
    </div>
  </Modal>;
}

export async function openEmojiStudio(file: File, guildId?: string | null) {
  const type = await detectImageType(file);
  if (!type) return showToast(t("azO1Pe"), { kind: "error" });
  const source = await readImageData(file, type);
  openModal((close) => <EmojiStudio file={file} source={source} guildId={guildId} close={close} />);
}

export async function openEmojiEditor(emoji: SavedEmoji, guildId: string) {
  const response = await fetch(emojiURL(emoji.id, !!emoji.animated, 128));
  const blob = response.ok ? await response.blob() : undefined;
  const type = blob && await detectImageType(blob);
  if (!type) return showToast(t("41/Kbh"), { kind: "error" });
  const file = new File([blob], `${emoji.name}.${type.slice(6)}`, { type });
  const source = await readImageData(file, type);
  openModal((close) => <EmojiStudio file={file} source={source} guildId={guildId} replaces={emoji} close={close} />);
}
