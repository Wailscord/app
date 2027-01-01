import { useState } from "react";
import { Avatar, Text, Spinner } from "@/components/common";
import type { Sticker } from "@/discord/types";
import { PencilIcon, XSmallIcon } from "@/icons";
import { t } from "@/i18n";
import { getUser } from "@/stores";
import { deleteGuildSticker } from "@/stores/actions/guildStickers";
import { displayName, userAvatarURL } from "@/utils";
import { StickerImage } from "@/views/expression/StickerImage";
import { openStickerMenu } from "@/views/menus/StickerContextMenu";

interface TileProps {
  guildId: string;
  sticker: Sticker;
  editable: boolean;
  edit(): void;
}

export function StickerTile({ guildId, sticker, editable, edit }: TileProps) {
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState("");
  const [hovered, setHovered] = useState(false);
  const user = sticker.user ?? (sticker.user_id ? getUser(sticker.user_id) : undefined);
  const remove = async () => {
    if (removing) return;
    setRemoving(true);
    setError("");
    try {
      await deleteGuildSticker(guildId, sticker.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("4sILBU"));
      setRemoving(false);
    }
  };
  return <article className="guildStickerTile" data-unavailable={sticker.available === false || undefined} aria-busy={removing}
    onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)} onContextMenu={(event) => openStickerMenu(event, sticker)}>
    <StickerImage sticker={sticker} size={72} play={hovered} />
    <div className="guildStickerInfo">
      <Text variant="body-xs/semibold" color="text-strong" lineClamp={1} title={sticker.name}>{sticker.name}</Text>
      {user && <div className="guildStickerUser">
        <Avatar src={userAvatarURL(user, false, 32)} size={16} aria-hidden />
        <Text variant="body-xs/normal" lineClamp={1}>{displayName(user)}</Text>
      </div>}
    </div>
    {editable && <div className="guildStickerActions">
      <button type="button" className="wc-focus-ring" disabled={removing} onClick={edit} aria-label={`${t("bt75uw")} ${sticker.name}`}><PencilIcon size="xs" /></button>
      <button type="button" className="wc-focus-ring" disabled={removing} onClick={() => void remove()} aria-label={`${t("N86XcP")} ${sticker.name}`}><XSmallIcon size="xs" /></button>
    </div>}
    {removing && <Spinner className="guildStickerRemoving" />}
    {error && <Text variant="body-xs/normal" color="text-feedback-critical" role="alert">{error}</Text>}
  </article>;
}
