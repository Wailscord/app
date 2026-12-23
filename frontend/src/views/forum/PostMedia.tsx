import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { cx } from "@/components/common";
import { ChannelType, type Channel } from "@/discord/types";
import { t } from "@/i18n";
import { proxied } from "@/platform/native";
import { usePostEmbeds } from "./postEmbeds";
import { ImagePlusIcon, PencilIcon } from "@/icons";
import { useComposerStore, type TrayUpload } from "@/views/composer/store";
import { UploadCard, UploadPreview } from "@/views/composer/Uploads";
import "@/views/composer/composer.css";
import "./postMedia.css";

export interface PostMediaProps {
  content: string;
  channel: Channel;
  tray: string;
  disabled: boolean;
  maxMB: number;
  addFiles(files: File[]): void;
}

function PostFiles({ channel, tray, disabled, addFiles }: PostMediaProps) {
  const uploads = useComposerStore((s) => s.uploads[tray]);
  const input = useRef<HTMLInputElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const badge = useId();
  const [open, setOpen] = useState(false);
  const media = channel.type === ChannelType.GUILD_MEDIA;
  const count = uploads?.length ?? 0;
  const popout = !media && count > 0 && open;
  const collapsed = !media && count > 0 && !popout;

  useLayoutEffect(() => {
    if (!count) setOpen(false);
    else if ((popout || media) && list.current) list.current.scrollLeft = list.current.scrollWidth;
  }, [count, popout, media]);

  function navigate(event: KeyboardEvent<HTMLUListElement>) {
    if (disabled || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key === "Escape" && popout) {
      add.current?.focus();
      setOpen(false);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      const item = (event.target as HTMLElement).closest("li");
      const next = event.key === "ArrowLeft" ? item?.previousElementSibling : item?.nextElementSibling;
      if (!(next instanceof HTMLElement)) return;
      (next.querySelector<HTMLButtonElement>(".postMediaAdd") ?? next).focus();
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }

  return <div className={media ? "postMediaStrip" : "postMediaPicker"}
    onMouseEnter={() => { if (collapsed && !disabled) setOpen(true); }}
    onMouseLeave={(event) => { if (popout && !event.currentTarget.querySelector(":focus-visible")) setOpen(false); }}
    onBlur={(event) => {
      const next = event.relatedTarget;
      if (popout && next && !event.currentTarget.contains(next) && !next.closest('[role="dialog"]')) setOpen(false);
    }}>
    <input hidden ref={input} type="file" disabled={disabled} multiple={(channel.rate_limit_per_user ?? 0) <= 0}
      onChange={({ currentTarget }) => {
        if (!disabled && currentTarget.files?.length) addFiles(Array.from(currentTarget.files));
        currentTarget.value = "";
      }} />
    <ul className={cx("postMediaFiles", popout && "postMediaPopout", (media || popout) && "scroller-base scroller-thin scroller-fade")}
      ref={list} aria-label={t("3AS4UM")} onKeyDown={navigate}>
      {(media || popout) && uploads?.map((upload) => !upload.isThumbnail && (
        <UploadCard key={upload.id} channelId={tray} upload={upload} compact disabled={disabled} />
      ))}
      <li key="add">
        <button ref={add} type="button" disabled={disabled} className={collapsed ? "postMediaCollapsed" : "postMediaAdd"}
          aria-label={t("nzoF5p")} aria-describedby={collapsed ? badge : undefined} aria-expanded={!media && count ? popout : undefined}
          onFocus={() => { if (collapsed) setOpen(true); }}
          onClick={() => collapsed ? setOpen(true) : input.current?.click()}>
          {collapsed && uploads ? <>
            <UploadPreview upload={uploads[0]} compact />
            <span id={badge} className="postMediaBadge body-xs/semibold">{count}</span>
          </> : <ImagePlusIcon size="custom" width={28} height={28} color="currentColor" />}
        </button>
      </li>
    </ul>
  </div>;
}

function PostThumbnail({ tray, disabled, maxMB, channel, content }: PostMediaProps) {
  const uploads = useComposerStore((s) => s.uploads[tray]);
  const input = useRef<HTMLInputElement>(null);
  const thumbnail = uploads?.find((upload) => upload.isThumbnail);
  const previews: TrayUpload[] = [];
  if (thumbnail) previews.push(thumbnail);
  else if (uploads) {
    for (const upload of uploads) {
      if (upload.preview || upload.file?.type.startsWith("video/")) previews.push(upload);
      if (previews.length === 4) break;
    }
  }
  const links = usePostEmbeds(channel, content, thumbnail || disabled ? 0 : 4 - previews.length);
  const count = previews.length + links.length;
  const label = count ? t("MxJI3f") : t("Cbiofa");
  const picker = <button type="button" className="postThumbnailPicker" disabled={disabled} aria-label={label}
    onClick={() => input.current?.click()}>
    {count ? <>
      <span className="postThumbnailMosaic" data-count={count} aria-hidden>
        {previews.map((upload) => <UploadPreview key={upload.id} upload={upload} compact />)}
        {links.map((src) => <img className="uploadMedia" key={src} src={proxied(src)} alt="" />)}
      </span>
      <span className="postThumbnailChange body-xs/medium">
        {label}{!thumbnail && <PencilIcon size="xs" color="currentColor" />}
      </span>
    </> : <>
      <ImagePlusIcon size="custom" width={39} height={39} color="currentColor" />
      <span className="body-xs/normal">{label}</span>
    </>}
  </button>;
  return <div className={cx("postThumbnail", count > 1 && "postThumbnailMulti")}>
    <input hidden ref={input} type="file" disabled={disabled} accept=".jpg,.jpeg,.png,.gif,.webp"
      onChange={({ currentTarget }) => {
        const file = currentTarget.files?.[0];
        if (!disabled && file) useComposerStore.getState().setThumbnail(tray, file, maxMB);
        currentTarget.value = "";
      }} />
    {thumbnail ? <ul aria-label={t("sqXj60")}>
      <UploadCard key={thumbnail.id} channelId={tray} upload={thumbnail} compact disabled={disabled}>{picker}</UploadCard>
    </ul> : picker}
  </div>;
}

export function PostMediaButton(props: PostMediaProps) {
  return props.channel.type === ChannelType.GUILD_MEDIA ? <PostThumbnail {...props} /> : <PostFiles {...props} />;
}

export function PostMediaStrip(props: PostMediaProps) {
  if (props.channel.type !== ChannelType.GUILD_MEDIA) return null;
  return <div className="postMediaSection">
    <div className="body-md/semibold">{t("omKGKu")}</div>
    <div className="body-sm/normal">{t("zUjLl+")}</div>
    <PostFiles {...props} />
  </div>;
}
