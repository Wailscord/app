import type { ReactNode } from "react";
import type { MemberActivityEntry } from "@/discord/memberActivity";
import { applicationWebURL } from "@/utils/externalURL";
import { ActivityBadges } from "@/views/members/activity/ActivityBadges";
import { ActivityThumbnail, spotifyLink, useActivityLink } from "@/views/members/activity/ActivityMedia";
import { useActivityGame, useOpenApp } from "./ActivityMenu";
import { CardLine, CardShell } from "./CardShell";

interface Details { title: string; subtitle?: string; openImage?: () => void; openTitle?: () => void; openSubtitle?: () => void }

function useDetails(entry: MemberActivityEntry, onClose?: () => void): Details | undefined {
  const link = useActivityLink(() => true);
  const openGame = useActivityGame(entry.content_type === 1 || entry.content_type === 3 ? entry.extra.application_id : undefined);
  const openApp = useOpenApp(entry.content_type === 8 ? entry.extra.application_id : undefined, onClose);
  const to = (href?: string) => href ? () => link(href) : undefined;
  switch (entry.content_type) {
    case 1: case 3: return { title: entry.extra.game_name, openImage: openGame, openTitle: openGame };
    case 8: return { title: entry.extra.activity_name, openImage: openApp, openTitle: openApp };
    case 2: {
      const open = entry.extra.url ? to(applicationWebURL(entry.extra.url)) : undefined;
      return { title: entry.extra.media_title, subtitle: entry.extra.media_subtitle, openImage: open, openTitle: open };
    }
    case 5: {
      const media = entry.extra.entries[0]?.media;
      if (!media) return;
      const podcast = media.media_type === 2, artist = media.artists?.[0];
      return {
        title: media.title ?? "", subtitle: podcast ? media.parent_title : artist?.name,
        openImage: to(spotifyLink(podcast ? "show" : "album", media.external_parent_id)),
        openTitle: to(spotifyLink(podcast ? "episode" : "track", media.external_id)),
        openSubtitle: to(podcast ? spotifyLink("show", media.external_parent_id) : spotifyLink("artist", artist?.external_id)),
      };
    }
  }
}

export function RecentCard({ userId, entry, menu, onClose }: { userId: string; entry: MemberActivityEntry; menu?: ReactNode; onClose?: () => void }) {
  const details = useDetails(entry, onClose);
  if (!details) return null;
  const { title, subtitle, openImage, openTitle, openSubtitle } = details;
  return <CardShell userId={userId} surface="modal" name={title} menu={menu} onClose={onClose}>
    <div className="up-activityContent">
      <ActivityThumbnail className={entry.content_type === 2 ? "pa-image is-poster" : "pa-image"} entry={entry} size={60} showCover={false} onClick={openImage} ariaLabel={title} />
      <div className="pa-details">
        <div>
          <CardLine title modal onClick={openTitle}>{title}</CardLine>
          <CardLine modal onClick={openSubtitle}>{subtitle}</CardLine>
        </div>
        <div className="pa-badges"><ActivityBadges entry={entry} location={entry.content_type === 5 ? "card" : "embed"} /></div>
      </div>
    </div>
  </CardShell>;
}
