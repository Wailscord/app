import { useCallback, useEffect, useRef, useState } from "react";
import { Button, FormSection, Heading, Modal, Spinner, Text, TextInput, Tooltip } from "@/components/common";
import type { Guild } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { CircleErrorIcon, FileDenyIcon, FileWarningIcon, SpeedometerIcon } from "@/icons";
import { t, tx } from "@/i18n";
import {
  createGuildEmoji, deleteGuildEmoji, emojiAlias, emojiNameError, emojiSlots, EMOJI_MAX_KB, EMOJI_MIME_TYPES,
  emojiUploadFailure, fetchGuildEmojis, getGuildEmojiAccess, readEmoji, renameGuildEmoji, type EmojiUploadFailure,
} from "@/stores/actions/guildEmoji";
import { subscriberEmojis } from "@/stores/actions/serverCreatorEmojiPolicy";
import { UploadArea, useDragUpload } from "@/views/composer/Uploads";
import { openEmojiEditor } from "@/views/expression/EmojiStudio";
import { BoostBanner } from "./BoostUpsell";
import { EmojiTable, type SavedEmoji } from "./EmojiTable";
import "./guildEmoji.css";

function EmojiDialog({ guildId, file, close }: { guildId: string; file: File; close: () => void }) {
  const [name, setName] = useState(() => emojiAlias(file.name.split(".")[0]));
  const [image, setImage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    readEmoji(file).then((value) => { if (current) setImage(value); }, (e: unknown) => {
      if (current) setError(e instanceof Error ? e.message : t("+ITMYX"));
    });
    return () => { current = false; };
  }, [file]);
  const invalid = emojiNameError(name);
  const disabled = busy || !!invalid || !image;
  const submit = async () => {
    if (disabled) return;
    setBusy(true);
    setError("");
    try {
      await createGuildEmoji(guildId, name, image);
      showToast(t("r0w9m/"), { kind: "success" });
      close();
    } catch (e) { setError(failureText(e)); }
    finally { setBusy(false); }
  };
  return <Modal title={t("DU0dy/")} size="small" onClose={close} dismissable={!busy} footer={<>
    <Button variant="secondary" disabled={busy} onClick={close}>{t("ETE/oC")}</Button>
    <Button disabled={disabled} submitting={busy} onClick={() => void submit()}>{t("RGJbYB")}</Button>
  </>}>
    <div className="guildEmojiDialog">
      {image && <img src={image} alt={t("RC22qg")} width={128} height={128} />}
      <TextInput label={t("m0YV7M")} autoFocus required value={name} onChange={(value) => { setName(value); setError(""); }}
        maxLength={32} error={invalid} disabled={busy} onKeyDown={(event) => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing) void submit();
        }} />
      {error && <Text color="text-feedback-critical" role="alert" variant="body-sm/normal">{error}</Text>}
    </div>
  </Modal>;
}

const failures = {
  size: { icon: FileWarningIcon, label: "YbdEFK", text: () => t("kIO9jy", { maxSize: EMOJI_MAX_KB }) },
  type: { icon: FileDenyIcon, label: "01Papm", text: () => t("azO1Pe") },
  resize: { icon: FileWarningIcon, label: "6WN/qk", text: () => t("6WN/qk") },
  rate: { icon: SpeedometerIcon, label: "4rjikl", text: () => t("Whhv4w") },
  slots: { icon: CircleErrorIcon, label: "5VmbbF", text: () => t("jP/Rqm") },
  animatedSlots: { icon: CircleErrorIcon, label: "rjFOZ2", text: () => t("6v5dP/") },
} as const;

function failureText(error: unknown) {
  const kind = emojiUploadFailure(error);
  return kind ? failures[kind].text() : error instanceof Error ? error.message : t("iLdiqY");
}

interface FailedFile { name: string; kind?: EmojiUploadFailure }

function BulkUpload({ guildId, files, close }: { guildId: string; files: File[]; close: () => void }) {
  const [failed, setFailed] = useState<FailedFile[]>();
  useEffect(() => {
    let current = true;
    async function upload() {
      const problems: FailedFile[] = [];
      for (const file of files) {
        if (!current) return;
        try {
          const image = await readEmoji(file);
          if (!current) return;
          await createGuildEmoji(guildId, emojiAlias(file.name.split(".")[0]), image);
          if (current) showToast(t("r0w9m/"), { kind: "success" });
        } catch (error) { problems.push({ name: file.name, kind: emojiUploadFailure(error) }); }
      }
      if (!current) return;
      if (problems.length) setFailed(problems);
      else close();
    }
    void upload();
    return () => { current = false; };
  }, [guildId, files, close]);
  if (!failed) return <Modal title={t("B/HSDd")} subtitle={t("k7OALr")} onClose={close}><Spinner /></Modal>;
  return <Modal title={t("AUIsQU")} onClose={close} footer={<Button variant="secondary" onClick={close}>{t("NX+WJN")}</Button>}>
    <ul className="guildEmojiFailures">{failed.map(({ name, kind }, index) => {
      const Icon = kind ? failures[kind].icon : CircleErrorIcon;
      return <li key={index}><Icon size="md" /><div>
        <Text variant="body-md/normal">{name}</Text>
        <Text variant="body-sm/normal" color="text-subtle">{t(kind ? failures[kind].label : "PanA4J")}</Text>
      </div><Tooltip position="right" text={t(kind === "rate" ? "dq9aTi" : "PanA4J")}><span className="guildEmojiFailureHint" data-rate={kind === "rate" || undefined}>
        <CircleErrorIcon width={20} height={20} /></span></Tooltip></li>;
    })}</ul>
  </Modal>;
}

function SlotsBanner({ guild, left }: { guild: Guild; left: number }) {
  const level = (guild.premium_tier ?? 0) + 1;
  if (level > 3 || left > 0) return null;
  return <BoostBanner guild={guild} tier={level} title={t("zT9SxY")} text={t("dBZ1RU", { level })} />;
}

function EmojiGroup({ guild, title, emojis, slots, edit }: {
  guild: Guild; title: string; emojis: SavedEmoji[]; slots: number; edit: (emoji: SavedEmoji) => void;
}) {
  const access = getGuildEmojiAccess(guild.id);
  const attempt = (work: Promise<void>) => { work.catch((error: unknown) => showToast(failureText(error), { kind: "error" })); };
  return <FormSection title={title}>
    <Text variant="body-sm/normal">{t("sgL8sI", { count: Math.max(slots - emojis.length, 0) })}</Text>
    {emojis.length ? <EmojiTable guildId={guild.id} emojis={emojis} canEdit={access?.canEdit} disabled={false} edit={edit}
      rename={(emoji, name) => attempt(renameGuildEmoji(guild.id, emoji.id, name))} remove={(emoji) => attempt(deleteGuildEmoji(guild.id, emoji.id))} />
      : <Text variant="body-md/normal" color="text-muted">{t("SpxYoT")}</Text>}
  </FormSection>;
}

function useEmojiList(guildId: string) {
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    fetchGuildEmojis(guildId).then(() => { if (active) setState("ready"); }, () => { if (active) setState("failed"); });
    return () => { active = false; };
  }, [guildId, attempt]);
  return { state, retry: () => { setState("loading"); setAttempt(attempt + 1); } };
}

function splitEmojis(guild: Guild) {
  const paid = new Set(subscriberEmojis(guild).map(({ id }) => id));
  const still: SavedEmoji[] = [], animated: SavedEmoji[] = [];
  for (const emoji of guild.emojis.toReversed()) {
    if (emoji.id && !paid.has(emoji.id)) (emoji.animated ? animated : still).push(emoji as SavedEmoji);
  }
  return { still, animated };
}

function sellsSubscriptions({ features }: Guild) {
  return !features.includes("CREATOR_MONETIZABLE_DISABLED") && (features.includes("CREATOR_MONETIZABLE") || features.includes("CREATOR_MONETIZABLE_PROVISIONAL"));
}

export function GuildEmoji({ guild, navigate }: { guild: Guild; navigate: (page: string) => void }) {
  const root = useRef<HTMLDivElement>(null), picker = useRef<HTMLInputElement>(null);
  const { state, retry } = useEmojiList(guild.id);
  const [queue, setQueue] = useState<File[]>([]);
  const [dropped, setDropped] = useState<File[]>();
  const finishDrop = useCallback(() => setDropped(undefined), []);
  const access = getGuildEmojiAccess(guild.id);
  const { still, animated } = splitEmojis(guild);
  const slots = emojiSlots(guild);
  const left = Math.max(slots - still.length, slots - animated.length);
  const dragging = useDragUpload(root, !!access?.canUpload && left > 0 && !dropped, setDropped);
  if (!access) return <Text role="alert">{t("RW4lJz")}</Text>;
  const edit = (emoji: SavedEmoji) => void openEmojiEditor(emoji, guild.id).catch(() => showToast(t("41/Kbh"), { kind: "error" }));
  return <div ref={root} className="guildEmoji">
    <UploadArea container={root.current?.closest(".guildSettings") ?? null} title={t("DU0dy/")} instructions={t("bpycfA")} dragging={dragging} />
    <Heading variant="heading-lg/semibold">{t("sMOuuS")}</Heading>
    <Text variant="body-md/normal">{t("TA1BR0", { count: slots })}</Text>
    <SlotsBanner guild={guild} left={Math.min(slots - still.length, slots - animated.length)} />
    <div className="guildEmojiUpload">
      {sellsSubscriptions(guild) && <Text variant="body-sm/normal">{tx("uMkfTo", {
        $link: (children, key) => <button key={key} type="button" className="guildSafetyLink wc-focus-ring" onClick={() => navigate("subscriptions-emoji")}>{children}</button>,
      })}</Text>}
      <input ref={picker} type="file" accept={EMOJI_MIME_TYPES.join(",")} multiple hidden onChange={(event) => {
        setQueue(Array.from(event.currentTarget.files ?? []));
        event.currentTarget.value = "";
      }} />
      <Button disabled={!access.canUpload} onClick={() => picker.current?.click()}>{t("DU0dy/")}</Button>
      <Text variant="body-xs/normal">{t("EgNCTi")}</Text>
    </div>
    {state === "failed" && <div className="guildSettingsFilter">
      <Text role="alert" color="text-feedback-critical" variant="body-sm/normal">{t("4sILBU")}</Text>
      <Button variant="link" size="small" onClick={retry}>{t("w3ND8L")}</Button>
    </div>}
    {!still.length && !animated.length ? state === "loading" ? <Spinner type="spinningCircle" /> : <div className="guildEmojiEmpty">
      <Heading variant="heading-lg/semibold" color="text-muted">{t("lxsmBd")}</Heading>
      <Text variant="body-md/normal" color="text-muted">{t("RBbtMy")}</Text>
    </div> : <>
      <EmojiGroup guild={guild} title={t("sMOuuS")} emojis={still} slots={slots} edit={edit} />
      <EmojiGroup guild={guild} title={t("wWjQye")} emojis={animated} slots={slots} edit={edit} />
    </>}
    {queue[0] && access.canUpload && <EmojiDialog key={queue.length} guildId={guild.id} file={queue[0]} close={() => setQueue(queue.slice(1))} />}
    {dropped && access.canUpload && <BulkUpload guildId={guild.id} files={dropped} close={finishDrop} />}
  </div>;
}
