import { FileField } from "./fields";
import { useEffect, useId, useRef, useState } from "react";
import { Button, Field, Modal, Select, Slider, Spinner, Text, TextInput, useFieldIds } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import type { Guild, SoundboardSound } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { getCurrentUserId } from "@/stores";
import { guildIconURL } from "@/utils/cdn";
import { VoiceNormalIcon } from "@/icons";
import { getGuildSounds, useSoundboardStore } from "@/stores/soundboard";
import { createGuildSound, editGuildSound, getSoundboardAccess, requestGuildSounds, validSoundFields } from "@/stores/actions/guildSoundboard";
import { guildAcronym } from "../ordering";
import { RelatedEmoji } from "./RelatedEmoji";
import { encodeSound } from "./soundFile";
import { loadClip, soundFileAccept, type SoundClip } from "./soundClip";
import { SoundTrimmer, type Selection } from "./SoundTrimmer";
import "./guildSoundboard.css";

type SoundDialogProps = { accountId: string; close(): void } & (
  | { guild: Guild; sound?: SoundboardSound; guilds?: undefined; source?: undefined }
  | { guild?: undefined; sound?: undefined; guilds: Guild[]; source: { file: File; name: string } }
);

function useClip(source?: File | string) {
  const [clip, setClip] = useState<SoundClip>();
  const [selection, select] = useState<Selection>({ start: 0, end: 0 });
  const [error, setError] = useState("");
  useEffect(() => {
    if (!source) return;
    const controller = new AbortController();
    setClip(undefined);
    setError("");
    loadClip(source, controller.signal).then((next) => {
      if (controller.signal.aborted) return;
      select({ start: 0, end: next.duration });
      setClip(next);
    }, (e: unknown) => {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : t("6w+Dyr"));
    });
    return () => controller.abort();
  }, [source]);
  return { clip, selection, select, error, loading: !!source && !clip && !error };
}

function SoundServer({ guilds, value, disabled, onChange }: { guilds: Guild[]; value: string; disabled: boolean; onChange(id: string): void }) {
  const ids = useFieldIds();
  useSoundboardStore((s) => s.v);
  useEffect(() => {
    for (const { id } of guilds) if (!getGuildSounds(id)) void requestGuildSounds(id).catch(() => undefined);
  }, [guilds]);
  const options = guilds.map((guild) => {
    const { id, name } = guild, icon = guildIconURL(guild, 48);
    const access = getSoundboardAccess(id);
    const slots = access ? Math.max(0, access.capacity - (access.sounds?.length ?? 0)) : 0;
    return { value: id, disabled: slots === 0, label: <span className="soundServer">{icon ? <img src={icon} width={24} height={24} alt="" /> : <span className="soundServerIcon" aria-hidden>{guildAcronym(name).slice(0, 2)}</span>}<span className="soundServerName">{name}</span>
      <span className="soundServerSlots"><VoiceNormalIcon size="xs" /><Text tag="span" variant="body-sm/medium" color="text-strong">{t("8Dyg1C", { slots })}</Text></span></span> };
  });
  const full = options.find((option) => option.value === value)?.disabled;
  return <Field ids={ids} label={t("UYt7iQ")}><Select aria-label={t("UYt7iQ")} placeholder={t(guilds.length ? "CunCMN" : "O3i2gV")} options={options}
    value={full ? null : value} onChange={onChange} disabled={disabled} /></Field>;
}

export function SoundDialog({ guild: fixed, accountId, sound, guilds, source, close }: SoundDialogProps) {
  const formId = useId(), ids = useFieldIds();
  const [guildId, setGuildId] = useState(guilds?.[0]?.id ?? "");
  const guild = fixed ?? guilds.find((item) => item.id === guildId) ?? guilds[0];
  const [file, choose] = useState(source?.file);
  const [name, setName] = useState(sound?.name ?? source?.name ?? "");
  const [emoji, setEmoji] = useState(sound?.emoji_id ?? sound?.emoji_name ?? "");
  const [level, setLevel] = useState(sound?.volume ?? 1);
  const [stage, setStage] = useState<"encoding" | "uploading" | "saving">();
  const [error, setError] = useState("");
  const live = useRef(false);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const { clip, selection, select, error: loadError, loading } = useClip(sound?.sound_id ?? file);
  const maximum = sound ? 1 : clip?.maxVolume ?? 1;
  const volume = Math.min(level, maximum);
  const custom = /^\d+$/.test(emoji);
  const fields = { name, volume, emoji_id: custom ? emoji : null, emoji_name: custom || !emoji ? null : emoji };
  const valid = validSoundFields(fields) && (sound || getSoundboardAccess(guild.id)?.canUpload !== false) && (sound || (clip && selection.end - selection.start <= 5000));
  const busy = stage != null;
  const save = async () => {
    if (!valid || busy || getCurrentUserId() !== accountId) return;
    setError("");
    try {
      if (sound) {
        setStage("saving");
        await editGuildSound(guild.id, sound.sound_id, fields);
      } else if (clip) {
        setStage("encoding");
        const data = await encodeSound(clip.buffer, selection.start, selection.end);
        if (!live.current || getCurrentUserId() !== accountId) return;
        setStage("uploading");
        await createGuildSound(guild.id, fields, data);
        showToast(t("T7dhBL"), { kind: "success" });
      }
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("Ka29xq"));
    } finally { setStage(undefined); }
  };
  const footer = <>
    <Button variant="secondary" disabled={busy} onClick={close}>{t("Khpixd")}</Button>
    <Button type="submit" form={formId} submitting={busy} disabled={!valid}>{t(sound ? "bZY171" : "RGJbYB")}</Button>
  </>;
  return <Modal title={t(sound ? "HmsZGS" : "ioD/9I")} footer={footer} dismissable={!busy} onClose={close}>
    <form className="soundForm" id={formId} onSubmit={(event) => { event.preventDefault(); void save(); }}>
      {(error || loadError) && <InlineNotice type="critical" role="alert">{error || loadError}</InlineNotice>}
      {loading && <Spinner />}
      {clip && <SoundTrimmer clip={clip} volume={volume} disabled={busy} selection={selection} change={sound ? undefined : select} />}
      {guilds && <SoundServer guilds={guilds} value={guildId} disabled={busy} onChange={(id) => { setGuildId(id); setEmoji(""); }} />}
      {!sound && !source && <FileField label={t("sSHaG7")} name={file?.name} placeholder={t("x+YUL9")} button={t("zpi3XG")} accept={soundFileAccept} disabled={busy} choose={(next) => { setError(""); choose(next); }} />}
      <div className="soundDetails">
        <TextInput label={t("NpJGaM")} placeholder={t("NpJGaM")} required maxLength={32} minLength={2} value={name} onChange={setName} disabled={busy} />
        <RelatedEmoji guild={guild} disabled={busy} value={emoji} change={setEmoji} />
      </div>
      <Field ids={ids} label={t("3CJlb1")} helperText={stage === "encoding" ? t("4IMMdB") : stage === "uploading" ? t("ndr58Q") : undefined}>
        <Slider value={volume} min={0} max={maximum} step={0.01} disabled={busy} aria-labelledby={ids.labelId} formatValue={(value) => `${(100 * value / maximum).toFixed(0)}%`} onChange={setLevel} />
      </Field>
    </form>
  </Modal>;
}
