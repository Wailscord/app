import { FileField } from "./fields";
import { useId, useState } from "react";
import { Button, Modal, Text, TextArea, TextInput, Field, useFieldIds } from "@/components/common";
import type { Guild, Sticker, StickerItem } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { ImagePlusIcon } from "@/icons";
import { t } from "@/i18n";
import { nameToSurrogate } from "@/markdown";
import type { UploadStickerInput } from "@/platform/types";
import { getCurrentUserId, useCurrentUser, useGuild, useGuildStore, useMemberStore } from "@/stores";
import { createGuildSticker, editGuildSticker, getGuildStickerAccess, validStickerFields } from "@/stores/actions/guildStickers";
import { toBase64 } from "@/views/composer/toBase64";
import { StickerImage } from "@/views/expression/StickerImage";
import { RelatedEmoji } from "./RelatedEmoji";
import { prepareStickerFile } from "./stickerFile";
import "./guildStickers.css";

type Access = NonNullable<ReturnType<typeof getGuildStickerAccess>>;
type Artwork = Pick<UploadStickerInput, "file" | "originalMD5"> & { preview: StickerItem; src: string };

interface DialogProps {
  guildId: string;
  accountId: string;
  stickerId?: string;
  close(): void;
}

export function useStickerAccess(guildId: string | null | undefined) {
  const guild = useGuild(guildId);
  useGuildStore((s) => guildId && s.unavailable.has(guildId));
  useMemberStore((s) => s.v);
  useCurrentUser();
  return { guild, access: guild && getGuildStickerAccess(guild.id) };
}

export function StickerDialog({ guildId, accountId, stickerId, close }: DialogProps) {
  const { guild, access } = useStickerAccess(guildId);
  const sticker = access?.stickers.find((s) => s.id === stickerId);
  const allowed = stickerId ? sticker && access?.canEdit(sticker) : access?.canUpload;
  if (!guild || !access || !allowed || access.accountId !== accountId) {
    return <Modal title={t("R5nQkS")} onClose={close}><Text role="alert">{t("RW4lJz")}</Text></Modal>;
  }
  return <StickerForm guild={guild} access={access} sticker={sticker} close={close} />;
}

async function artworkFor(input: File, access: Access): Promise<Artwork> {
  const { file, originalMD5, format } = await prepareStickerFile(input, access.maxBytes, access.allowLottie);
  const data = await toBase64(file);
  return {
    file: { name: file.name, contentType: file.type, data }, originalMD5,
    preview: { id: "", name: file.name, format_type: format }, src: `data:${file.type};base64,${data}`,
  };
}

function StickerPreviews({ sticker, artwork, failed }: { sticker?: Sticker; artwork?: Artwork; failed(): void }) {
  const preview = artwork?.preview ?? sticker;
  return <div className="stickerPreviewRow">
    {(["qOsjZh", "YC5NAI"] as const).map((label) => <div key={label} role="img" aria-label={t(label)} className="stickerPreviewPane">
      {preview ? <StickerImage sticker={preview} size={160} play src={artwork?.src} onError={artwork ? failed : undefined} /> : <ImagePlusIcon size="lg" />}
    </div>)}
  </div>;
}

function StickerFileField({ sticker, artwork, busy, choose }: { sticker?: Sticker; artwork?: Artwork; busy: boolean; choose(file: File): void }) {
  if (!sticker) return <FileField label={t("AM3mzX")} name={artwork?.file.name} placeholder={t("rUYLJ4")} button={t("xEnDUa")}
    accept=".json,.png,.apng,.gif,.jpg,.jpeg" disabled={busy} choose={choose} />;
  const extension = ["", "webp", "png", "json", "gif"][sticker.format_type ?? 1];
  return <TextInput label={t("wp36sx")} required disabled value={`${sticker.name}.${extension}`} />;
}

interface FormProps {
  guild: Guild;
  access: Access;
  sticker?: Sticker;
  close(): void;
}

function StickerForm({ guild, access, sticker, close }: FormProps) {
  const id = useId(), preview = useFieldIds();
  const [name, setName] = useState(sticker?.name ?? "");
  const [tags, setTags] = useState(() => nameToSurrogate(sticker?.tags ?? "") || sticker?.tags || "");
  const [description, setDescription] = useState(sticker?.description ?? "");
  const [artwork, setArtwork] = useState<Artwork>();
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const busy = reading || saving;
  const fields = { name, tags, description };
  const target = sticker ?? artwork;
  const valid = target && validStickerFields(fields);
  const choose = async (input: File) => {
    setError("");
    setReading(true);
    setArtwork(undefined);
    try {
      setArtwork(await artworkFor(input, access));
    } catch (e) {
      setError(e instanceof Error ? e.message : t("/WIYNX"));
    } finally { setReading(false); }
  };
  const save = async () => {
    if (!valid || busy || getCurrentUserId() !== access.accountId) return;
    setError("");
    setSaving(true);
    try {
      if ("id" in target) await editGuildSticker(guild.id, target.id, fields);
      else {
        await createGuildSticker(guild.id, { ...fields, file: target.file, originalMD5: target.originalMD5 });
        showToast(t("QR85gd"), { kind: "success" });
      }
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("4sILBU"));
    } finally { setSaving(false); }
  };
  const footer = <>
    <Button variant="secondary" disabled={saving} onClick={close}>{t("oEAioF")}</Button>
    <Button form={id} type="submit" submitting={saving} disabled={!valid || reading}>{t(sticker ? "Arwnev" : "3UB9ad")}</Button>
  </>;
  return <Modal title={t("yxVsBJ")}
    subtitle={t(access.allowLottie ? "alYXBF" : "kpcMft", { fileSize: access.fileSize })}
    footer={footer} dismissable={!saving} onClose={close}>
    <form className="stickerForm" id={id} onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <Field ids={preview} label={t("gjdiKE")}>
        <StickerPreviews sticker={sticker} artwork={artwork} failed={() => { setArtwork(undefined); setError(t("/WIYNX")); }} />
      </Field>
      <StickerFileField sticker={sticker} artwork={artwork} busy={busy} choose={choose} />
      <RelatedEmoji guild={guild} value={tags} change={setTags} disabled={saving} required />
      <TextInput label={t("0VRh6n")} required maxLength={30} minLength={2} placeholder={t("3fGttT")} disabled={saving} value={name} onChange={setName} />
      <TextArea label={t("uGccej")} helperText={t("S6jlDj")} placeholder={t("zwR0fa")} maxLength={100} minLength={2} disabled={saving} value={description} onChange={setDescription} />
      {error && <Text variant="body-sm/normal" color="text-feedback-critical" role="alert">{error}</Text>}
    </form>
  </Modal>;
}
