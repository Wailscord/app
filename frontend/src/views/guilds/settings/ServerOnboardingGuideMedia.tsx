import { useRef, useState } from "react";
import { Button, ContextMenu, Heading, MenuItem, Popout, Text, type MenuPosition, TextButton } from "@/components/common";
import { t } from "@/i18n";
import { BoostGemIcon, ImagePlusIcon, PencilIcon, ReactionIcon, TrashIcon, UploadIcon } from "@/icons";
import type { Guild } from "@/discord/types";
import type { GuideEmoji, GuideResource } from "@/stores/actions/serverOnboardingGuide";
import { EmojiPicker } from "@/views/expression/EmojiPicker";
import { openPerkUpsell } from "./PerkUpsell";
import { animatedImage } from "@/utils/imageType";
import { readGuildSpaceImage } from "@/views/guildSpace/images";
import { guideAsset, guideThumbnail as publishedThumbnail } from "../guideMedia";
import { ImageCrop } from "@/views/imageCrop/ImageCrop";
import { imageError } from "@/views/menus/imageError";

export function guideThumbnail(row: GuideResource, task: boolean) {
  if (row.pendingIcon) return row.pendingIcon;
  if (row.pendingIcon !== null || row.emoji) return publishedThumbnail(row, task);
}

interface ThumbnailProps {
  guildId: string;
  task: boolean;
  row: GuideResource;
  change(image: string | null, emoji: GuideEmoji | null): void;
  reading: boolean;
  setReading(value: boolean): void;
}

export function GuideThumbnailInput({ guildId, row, task, change, reading, setReading }: ThumbnailProps) {
  const input = useRef<HTMLInputElement>(null);
  const [menu, setMenu] = useState<MenuPosition>();
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState("");
  const image = guideThumbnail(row, task);
  const title = t(task ? "gs5rQm" : "CB6dyu");
  const choose = () => input.current?.click();
  const clear = () => { setError(""); change(null, null); };
  const label = row.emoji?.name ? t("8bCGTO", { name: row.emoji.name }) : image ? t("uA3dAs", { name: title }) : title;
  async function upload(file: File) {
    setReading(true);
    setError("");
    try {
      const source = await readGuildSpaceImage(file);
      if (!/^data:image\/(?:png|jpeg);/.test(source)) throw new Error(t("azO1Pe"));
      change(source, null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("+ITMYX"));
    } finally { setReading(false); }
  }
  return <div className="onboardGuideSplit">
    <div><Heading variant="heading-sm/semibold">{title}</Heading>
      <Text variant="body-xs/medium" color="text-muted">{t(task ? "LjsoiT" : "Kcdk7D")}</Text>
      {error && <Text variant="body-xs/normal" color="text-feedback-critical" role="alert">{error}</Text>}
    </div>
    <div>
      <input hidden ref={input} type="file" accept=".jpg,.jpeg,.png" disabled={reading} onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (file) void upload(file);
      }} />
      <Popout shouldShow={picking} position="top" onRequestClose={() => setPicking(false)} renderPopout={({ closePopout }) =>
        <EmojiPicker guildId={guildId} channelId={row.channel_id || null} relatedEmoji onClose={closePopout} onSelect={(emoji) => {
          setError("");
          change(null, { ...emoji, animated: !!emoji.animated });
          closePopout();
        }} />}>
        <button type="button" className="onboardGuideThumbnail wc-focus-ring" disabled={reading}
          aria-label={task ? t(image ? "bt75uw" : "XqMe3N") : t("2YKkdd")} aria-haspopup={task ? "menu" : undefined}
          onClick={(event) => {
            if (!task) return choose();
            const rect = event.currentTarget.getBoundingClientRect();
            setMenu({ x: rect.left, y: rect.bottom });
          }}>
          {image ? <img src={image} alt={label} width={task ? 56 : 72} height={task ? 56 : 72} /> : task ? <ImagePlusIcon size="md" /> : <UploadIcon size="md" />}
          {image && <PencilIcon size="xs" />}
        </button>
      </Popout>
      {!task && image && <TextButton textVariant="body-sm/medium" onClick={clear} disabled={reading}>{t("N86XcP")}</TextButton>}
      {menu && <ContextMenu position={menu} aria-label={t("DEoVWZ")} onClose={() => setMenu(undefined)}>
        <MenuItem id="emoji" label={t("amsyN+")} icon={ReactionIcon} action={() => setPicking(true)} />
        <MenuItem id="upload" label={t("2YKkdd")} icon={UploadIcon} action={choose} />
        {(image || row.emoji) && <MenuItem id="clear" color="danger" label={t("ZCLmoR")} icon={TrashIcon} action={clear} />}
      </ContextMenu>}
    </div>
  </div>;
}

interface BannerProps {
  guild: Guild;
  value: string | null | undefined;
  busy: boolean;
  change(next: string | null): void;
}

export function GuideBanner({ guild, value, busy, change }: BannerProps) {
  const input = useRef<HTMLInputElement>(null);
  const [crop, setCrop] = useState<{ file: File; source: string }>();
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const enabled = guild.features.includes("BANNER");
  const image = value !== undefined ? value : guild.home_header && guideAsset("home-headers", guild.id, guild.home_header, 1096);
  const disabled = busy || reading;
  function choose() {
    if (enabled) return input.current?.click();
    openPerkUpsell(guild, "banner");
  }
  return <section>
    <Heading variant="heading-lg/semibold">{t("BBj1nY")} <span className="serverPerkBadge"><BoostGemIcon size="xs" />{t(enabled ? "0O+87i" : "C7e2Bo")}</span></Heading>
    <Text variant="body-sm/normal">{t("Vwintv")}</Text>
    <input hidden type="file" ref={input} disabled={!enabled || disabled} accept=".png,.jpg,.jpeg,.jfif,.webp,.avif" onChange={async (event) => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (!file) return;
      setError("");
      setReading(true);
      try {
        const source = await readGuildSpaceImage(file);
        if (animatedImage(source)) throw new Error(t("azO1Pe"));
        setCrop({ file, source });
      } catch (reason) { setError(imageError(reason)); }
      finally { setReading(false); }
    }} />
    <div className="onboardGuideBannerButtons">
      <Button variant={enabled ? "brand" : "expressive"} icon={enabled ? undefined : BoostGemIcon} submitting={reading} disabled={disabled} onClick={choose}>{t(enabled ? "yG2pUi" : "+7XY31")}</Button>
      {enabled && image && <TextButton disabled={disabled} onClick={() => change(null)}>{t("N86XcP")}</TextButton>}
    </div>
    <button type="button" className="onboardGuideBanner wc-focus-ring" disabled={disabled} onClick={choose} aria-label={t(enabled ? "NyXznh" : "+7XY31")}>
      {image ? <><img src={image} alt="" /><PencilIcon size="md" /></> : <ImagePlusIcon size="md" />}
    </button>
    {error && <Text color="text-feedback-critical" role="alert">{error}</Text>}
    {enabled && !busy && crop && <ImageCrop {...crop} kind="guide" close={() => setCrop(undefined)} apply={(data) => {
      setCrop(undefined);
      change(data);
    }} />}
  </section>;
}
