import { useEffect, useState } from "react";
import { Text } from "@/components/common";
import { t, tx, type TagHandler } from "@/i18n";
import type { GameRecord } from "@/discord/games";
import type { User } from "@/discord/types";
import type { ProfileContentSection } from "./contentTypes";
import { acknowledgeProfileSection, useProfileContent, useWidgetTitle } from "./profileContent";
import { ProfileBoard } from "./ProfileBoard";
import { WishlistPanel, WishlistPreview } from "./ProfileWishlist";
import type { ProfileData } from "./useProfileData";
import "./profileUpdates.css";

type Content = ReturnType<typeof useProfileContent>;
export type ProfileTarget = string | { currentGame: GameRecord } | { highlightedApplicationIds: ReadonlySet<string>; session: AbortSignal };
export type OpenProfile = (tab?: ProfileContentSection | "servers" | "friends", target?: ProfileTarget) => void;

function NewContent({ content, onOpen, sidebar }: { content: Content; onOpen: OpenProfile; sidebar: boolean }) {
  const first = useWidgetTitle(content.fresh);
  const count = sidebar ? 0 : content.newSkuIds.size;
  const widgets = content.fresh.length;
  const openWishlist = () => onOpen("wishlist");
  const openBoard = () => onOpen("widgets", first?.id ?? content.fresh[0]?.id);
  const link = (open: () => void): TagHandler => (children, key) =>
    <button className="up-updateLink wc-focus-ring" key={key} type="button" onClick={open}>{children}</button>;
  const dot = <span className="up-updateDot" aria-hidden />;
  if (widgets && (first || count)) {
    const message = count ? tx("6fAJWt", { widgetsHook: link(openBoard), wishlistHook: link(openWishlist) }) :
      tx(widgets === 1 ? "q0ghly" : "LqOO0d", { widgetName: first?.name, widgetHook: link(openBoard), count: widgets - 1 });
    return <div className="up-overlay up-updateRow">{dot}<Text variant="body-xs/medium">{message}</Text></div>;
  }
  if (!count) return null;
  const label = t("wKJfIg", { count });
  return <button type="button" className="up-overlay up-updateRow wc-focus-ring" onClick={openWishlist} aria-label={label}>
    {dot}<Text variant="body-xs/medium">{label}</Text>
  </button>;
}

export function ProfileUpdates({ data, onOpen, sidebar }: { data: ProfileData; onOpen: OpenProfile; sidebar: boolean }) {
  const content = useProfileContent(data, sidebar ? "sidebar" : "popout");
  const { owner, wishlist, newSkuIds } = content;
  return <>
    <NewContent content={content} sidebar={sidebar} onOpen={onOpen} />
    {sidebar && data.user && wishlist && <WishlistPreview user={data.user} wishlist={wishlist} newIds={newSkuIds}
      onOpen={() => onOpen("wishlist")} onItemClick={() => void acknowledgeProfileSection(owner, "wishlist").catch(() => undefined)} />}
  </>;
}

export function ProfileContentView({ content, section, user, guildId, target, onClose }: {
  content: Content; section: ProfileContentSection; user: User; guildId?: string; target?: string; onClose: () => void;
}) {
  const { owner, widgets, wishlist, newWidgetIds, newSkuIds } = content;
  const [newIds] = useState(section === "widgets" ? newWidgetIds : newSkuIds);
  useEffect(() => {
    void acknowledgeProfileSection(owner, section).catch(() => undefined);
  }, [owner, section]);
  if (section === "widgets") return <ProfileBoard user={user} widgets={widgets} newIds={newIds} scrollTarget={target} guildId={guildId} onClose={onClose} />;
  return wishlist && <WishlistPanel user={user} wishlist={wishlist} newIds={newIds} onClose={onClose} />;
}
