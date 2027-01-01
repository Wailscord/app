import { lazy, Suspense, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Button, Modal, Spinner, Text, TextButton } from "@/components/common";
import { IllustratedModal } from "@/components/common/IllustratedModal";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { BoostGemIcon, CheckmarkSmallIcon, GifIcon, ImagePlusIcon, NitroWheelIcon } from "@/icons";
import { t, tx } from "@/i18n";
import type { ProfileChanges } from "@/stores/actions/account";
import { proxied } from "@/platform/native";
import { privatePanelSession } from "@/stores/actions/privatePanelSession";
import { archivedAvatarURL, currentAvatar, type RecentAvatar } from "@/stores/recentAvatars";
import { assetURL, isAnimatedHash } from "@/utils/cdn";
import { animatedImage } from "@/utils/imageType";
import { ImageCrop } from "@/views/imageCrop/ImageCrop";
import { openNitroPurchase } from "@/views/nitroOrbs";
import { NitroAffinity } from "@/views/nitroSubscription/NitroAffinity";
import { RecentAvatars } from "./RecentAvatars";
import { avatarDescription, downloadProfileImage, profileGifURL, profileImageTypes, readProfileImage } from "./profileAsset";
import { openSettings } from "./store";
import { imageError } from "@/views/menus/imageError";
import "./profileImagePicker.css";

const GifPicker = lazy(() => import("@/views/expression/GifPicker").then(({ GifPicker }) => ({ default: GifPicker })));
const montage = [
  ["1071e0c5ceaf6ef7.png", "153f9d50b423a199.gif"], ["6d14801ca95f25f1.png", "e629538747745c9a.gif"],
  ["4637e85fff87537c.png", "963f22200d58a4d8.gif"], ["ca693e3ef16951f4.png", "918ac9ba948b5e6b.gif"],
];
type Field = "avatar" | "banner";
type ChangeImage = (data: string | null, origin?: ProfileChanges["avatarOrigin"]) => void;

function PreviewNotice() {
  return <div className="profilePreviewNotice"><NitroWheelIcon size="md" color="var(--premium-tier-2-purple)" aria-hidden />
    <Text variant="body-md/normal" color="text-strong">{tx("Og803x", { $b: (children, key) => <strong key={key}>{children}</strong> })}</Text>
    <TextButton textVariant="body-sm/medium" onClick={openNitroPurchase}>{tx("944tDv", { $b: (children, key) => <strong key={key}>{children}</strong> })}</TextButton>
  </div>;
}

export function CropImage({ file, field, canAnimate, preview, onApply, onClose }: {
  file: File;
  field: Field | "guild-icon";
  canAnimate: boolean;
  preview?: boolean;
  onApply(data: string, edited: boolean): void;
  onClose(): void;
}) {
  const [source, setSource] = useState<string>();
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    void readProfileImage(file).then((value) => { if (active) setSource(value); }, (reason) => {
      if (!active) return;
      const text = imageError(reason);
      if (text) setError(text);
      else onClose();
    });
    return () => { active = false; };
  }, [file]);
  if (!source) return <Modal title={t("DxAYCF")} onClose={onClose}>
    {error ? <Text color="text-feedback-critical" role="alert">{error}</Text> : <Spinner aria-label={t("pfChQr")} />}
  </Modal>;
  return <ImageCrop file={file} source={source} kind={field} close={onClose} apply={onApply} allowAnimation={canAnimate}
    animatedNotice={preview && <PreviewNotice />} />;
}

export function GifBrowser({ busy, select }: { busy: boolean; select(url?: string): void }) {
  return <div className="profileGifBrowser" aria-busy={busy}>
    <div inert={busy}><Suspense fallback={<Spinner />}><GifPicker hideFavorites onSelect={(gif) => select(profileGifURL(gif.gif_src))} /></Suspense></div>
  </div>;
}

export interface SourcePerk { unlocked: boolean; level: string }
function PerkLevel({ id, perk: { unlocked, level } }: { id: string; perk: SourcePerk }) {
  return <>
    <Text tag="span" variant="body-xs/medium" color="text-subtle" className="profileImagePerk" aria-hidden>
      {unlocked ? <CheckmarkSmallIcon size="xs" color="currentColor" /> : <BoostGemIcon size="xs" color="currentColor" />}{level}</Text>
    <span id={id} className="hiddenVisually">{t(unlocked ? "u3L3TX" : "r/v25U", { levelName: level })}</span>
  </>;
}

interface ImageSourcesProps {
  field: Field | "background" | "server"; disabled: boolean; upload(): void; browse(): void;
  perks?: { upload: SourcePerk; gif: SourcePerk };
}
export function ImageSources({ field, disabled, upload, browse, perks }: ImageSourcesProps) {
  const background = field === "background", id = useId();
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const animate = !useReducedMotion() && (hover || focus);
  return <div className="profileImageSources">
    <ul className="profileImageOptions" aria-label={t("iBnqtQ")}>
      <li><button type="button" className="profileImageOption wc-focus-ring" onClick={upload} disabled={disabled} aria-describedby={perks && `${id}-upload`}>
        <ImagePlusIcon size="md" />
        <Text tag="span" variant="body-sm/semibold" color="text-strong">{field === "banner" && <NitroWheelIcon size="xs" aria-label={t("5AFxuK")} />}{t(background ? "xsW8u6" : "MsUY/S")}</Text>
        {perks && <PerkLevel id={`${id}-upload`} perk={perks.upload} />}
      </button></li>
      <li><button type="button" className="profileImageOption profileGifOption wc-focus-ring" onClick={browse} disabled={disabled} aria-describedby={perks && `${id}-gif`}
        onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)} onFocus={(event) => setFocus(event.currentTarget.matches(":focus-visible"))} onBlur={() => setFocus(false)}>
        <div className="profileGifMontage" aria-hidden>{montage.map(([still, gif]) => <div key={still}
          style={{ backgroundImage: `url("${assetURL(animate ? gif : still)}")` }} />)}</div>
        <GifIcon size="md" />
        <Text tag="span" variant="body-sm/semibold" color="text-strong">{!background && !perks && <NitroWheelIcon size="xs" aria-label={t("5AFxuK")} />}{t("xsC+/y")}</Text>
        {perks && <PerkLevel id={`${id}-gif`} perk={perks.gif} />}
      </button></li>
    </ul>
    {field !== "avatar" && !perks && <Text variant="body-sm/normal" color="text-muted">{t(background ? "72OaxN" : "IhzZlo")}</Text>}
  </div>;
}

const offerArt = {
  avatar: {
    still: "952d754b692331abbff51e73987a8225a8f575ab4c15c78cedd6eae52df8cfcd.png",
    video: "ff17d0a86cea893ae6549442f7a9d59156ab55fefd763101bf3f084e66b43c9a.webm",
  },
  banner: {
    still: "0bc6a69d6e92680555db63e45a625c42bc8b62eb70105dcfa6aede62e92425b1.png",
    video: "2459a0298500b1ce2b31f7c984127b2852aefd11b8cde8d518e115489da9f01b.webm",
  },
};
const contentAsset = (name: string) => proxied(`https://cdn.discordapp.com/assets/content/${name}`);

function NitroOffer({ field, close }: { field: Field; close(): void }) {
  const reduced = useReducedMotion();
  const [failed, setFailed] = useState(false);
  const avatar = field === "avatar", { still, video } = offerArt[field];
  return <IllustratedModal className="profileImageOffer" title={t(avatar ? "X7tO60" : "zXPa2C")} subtitle={t(avatar ? "ifCRdB" : "yQAnf4")} onClose={close}
    graphic={reduced || failed ? contentAsset(still) ?? "" : <video src={contentAsset(video)} autoPlay loop muted playsInline aria-hidden onError={() => setFailed(true)} />}
    footer={<>
      <Button variant="secondary" onClick={() => { close(); openSettings("nitro"); }}>{t("PcTCB7")}</Button>
      <Button variant="expressive" icon={NitroWheelIcon} onClick={() => { close(); openNitroPurchase(); }}>{t("pj0XBN")}</Button>
    </>}>
    <NitroAffinity />
  </IllustratedModal>;
}

interface PickerProps {
  field: Field;
  disabled: boolean;
  locked?: boolean;
  localOnly?: boolean;
  canAnimate: boolean;
  hasImage: boolean;
  label?: string;
  server?: boolean;
  openRequest?: number;
  onChange: ChangeImage;
}

export function ImageSelector({ field, canAnimate, locked, group = false, close, onChange }: Pick<PickerProps, "field" | "canAnimate" | "locked" | "onChange"> & {
  group?: boolean;
  close(): void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [session] = useState(() => privatePanelSession(() => true));
  const controller = useRef<AbortController | null>(null);
  const [gifs, setGifs] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [selection, select] = useState<{ file: File; archived?: RecentAvatar }>();
  const [offer, setOffer] = useState(false);
  useLayoutEffect(() => () => controller.current?.abort(), []);

  function assertCurrent(archived?: RecentAvatar) {
    session.assertCurrent();
    if (archived && !currentAvatar(archived)) throw new Error(t("fZRH9P"));
  }
  async function download(src?: string, archived?: RecentAvatar) {
    if (controller.current) return;
    const task = new AbortController();
    controller.current = task;
    setBusy(true);
    setError("");
    try {
      assertCurrent(archived);
      const name = archived ? archived.description?.split(",", 1)[0] || t("lqaIxI") : "selected";
      const file = await downloadProfileImage(src, task.signal, name);
      task.signal.throwIfAborted();
      assertCurrent(archived);
      select({ file, archived });
    } catch (reason) {
      if (!task.signal.aborted) setError(reason instanceof Error && reason.message === t("KNp9Md") ? reason.message : t("fZRH9P"));
    } finally {
      controller.current = null;
      if (!task.signal.aborted) setBusy(false);
    }
  }
  if (offer) return <NitroOffer field={field} close={close} />;
  if (selection) {
    const { file, archived } = selection;
    return <CropImage field={field} file={file} canAnimate preview={locked || !canAnimate} onClose={() => select(undefined)} onApply={(data, edited) => {
      try { assertCurrent(archived); } catch { close(); return; }
      if (locked || !canAnimate && (animatedImage(data) || isAnimatedHash(archived?.storageHash))) {
        setOffer(true);
        return;
      }
      onChange(data, archived && !edited ? { archived } : { description: avatarDescription(file, !!archived) });
      close();
    }} />;
  }
  return <Modal key={gifs ? "gif" : "sources"} title={t(gifs ? "xsC+/y" : group ? "6yrpFR" : "DToW4e")} className="profileImageSelection"
    onClosing={() => { controller.current?.abort(); }} onClose={close}>
    {gifs ? <GifBrowser busy={busy} select={(url) => void download(url)} /> : <>
      <input hidden ref={input} type="file" accept={profileImageTypes.join(",")} disabled={busy} onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (file) { setError(""); select({ file }); }
      }} />
      <ImageSources field={field} disabled={busy} upload={() => input.current?.click()} browse={() => { setError(""); setGifs(true); }} />
      {field === "avatar" && !group && <RecentAvatars disabled={busy} onSelect={(avatar) => void download(archivedAvatarURL(session.account, avatar, 1024, true), avatar)} />}
    </>}
    {busy && <Spinner aria-label={t("pfChQr")} />}
    {error && <Text color="text-feedback-critical" role="alert">{error}</Text>}
  </Modal>;
}

export function ProfileImagePicker({ field, disabled, locked, localOnly, canAnimate, hasImage, label: custom, server, openRequest, onChange }: PickerProps) {
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File>();
  const avatar = field === "avatar";
  const label = custom ?? t(avatar ? "4OynCD" : "N0bC3P");
  const remove = avatar ? server ? "TDjKDm" : "twB3fz" : server ? "jHlJNS" : "tT9n7D";
  useLayoutEffect(() => {
    if (disabled) { setOpen(false); setFile(undefined); }
  }, [disabled]);
  useEffect(() => { if (openRequest) setOpen(true); }, [openRequest]);
  return <div className="profileImageActions">
    {localOnly && <input hidden ref={input} aria-label={label} type="file" accept={profileImageTypes.join(",")} disabled={disabled} onChange={(event) => {
      setFile(event.currentTarget.files?.[0]);
      event.currentTarget.value = "";
    }} />}
    <Button size="small" disabled={disabled} onClick={() => localOnly ? input.current?.click() : setOpen(true)}>{label}</Button>
    {hasImage && <Button size="small" variant="secondary" disabled={disabled} onClick={() => onChange(null)}>{t(remove)}</Button>}
    {!disabled && open && <ImageSelector field={field} canAnimate={canAnimate} locked={locked} onChange={onChange} close={() => setOpen(false)} />}
    {!disabled && file && <CropImage field={field} file={file} canAnimate={canAnimate} onClose={() => setFile(undefined)} onApply={(data) => {
      onChange(data);
      setFile(undefined);
    }} />}
  </div>;
}
