import { useEffect, useMemo, useState } from "react";
import { Button, Text, Tooltip } from "@/components/common";
import { t } from "@/i18n";
import { XSmallIcon } from "@/icons";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent } from "@/stores/discovery";
import { loadChannelAffinities, useChannelAffinities } from "@/stores/channelAffinities";
import { useLurkingStore } from "@/stores/lurking";
import { loadUserAffinities, useUserAffinities } from "@/stores/userAffinities";
import { DestinationIcon } from "@/views/chat/message/DestinationIcon";
import type { Destination } from "@/views/chat/message/forwarding";
import { addToFavorites, saveFavorite } from "./actions";
import { destinationChannel, useFavoriteDestinations } from "./dialogs";

export function rankSuggestions(rows: readonly Destination[], channels: readonly string[], people: readonly string[], max = 4): Destination[] {
  const byChannel = new Map(rows.flatMap((row) => row.channel ? [[row.channel.id, row] as const] : []));
  const byPerson = new Map(rows.flatMap((row) => row.user ? [[row.user.id, row] as const] : []));
  const picked = new Set<Destination>();
  const queue = (ids: readonly string[], found: ReadonlyMap<string, Destination>) => {
    let next = 0;
    return () => {
      while (next < ids.length) {
        const row = found.get(ids[next++]);
        if (row && !picked.has(row)) return row;
      }
    };
  };
  const channel = queue(channels, byChannel), person = queue(people, byPerson);
  while (picked.size < max) {
    const row = picked.size % 2 ? person() ?? channel() : channel() ?? person();
    if (!row) break;
    picked.add(row);
  }
  for (const row of rows) {
    if (picked.size >= max) break;
    picked.add(row);
  }
  return [...picked];
}

export function useFavoriteSuggestions(): Destination[] {
  const connected = useLurkingStore((s) => s.connected);
  const shown = useDiscoveryContent(DiscoveryContent.FAVORITES_GUILD_SUGGESTIONS, connected);
  const destinations = useFavoriteDestinations();
  const channels = useChannelAffinities((s) => s.channels), users = useUserAffinities((s) => s.users);
  useEffect(() => {
    if (!shown) return;
    void loadChannelAffinities();
    void loadUserAffinities();
  }, [shown]);
  return useMemo(() => shown ? rankSuggestions(destinations, channels,
    users.toSorted((a, b) => (b.dm_probability ?? 0) - (a.dm_probability ?? 0)).map((row) => row.other_user_id)) : [], [shown, destinations, channels, users]);
}

function Suggestion({ row }: { row: Destination }) {
  const [busy, setBusy] = useState(false);
  async function add() {
    setBusy(true);
    const id = await destinationChannel(row);
    if (id) addToFavorites([id], { categoryName: t("OGiMXJ") });
    setBusy(false);
  }
  const sub = row.guild ?? (row.user?.username !== row.name ? row.user?.username : undefined);
  return <li className="fav_suggestion">
    <DestinationIcon row={row} />
    <span className="fav_suggestionName">
      <Text tag="span" variant="body-md/medium" lineClamp={1}>{row.name}</Text>
      {sub && <Text tag="span" variant="body-xs/medium" color="text-subtle" lineClamp={1}>{sub}</Text>}
    </span>
    <Button size="small" variant="secondary" submitting={busy} aria-label={t("Hevebj", { name: row.name })} onClick={() => void add()}>{t("OYkgVk")}</Button>
  </li>;
}

export function FavoriteSuggestions({ rows, divider }: { rows: Destination[]; divider?: boolean }) {
  if (!rows.length) return null;
  return <>
    <section className="fav_suggestions">
      <div className="fav_suggestionsHeader">
        <h3 className="cat_name">{t("QfMR3A")}</h3>
        <Tooltip text={t("WAI6xu")}>
          <button type="button" className="fav_dismiss" aria-label={t("p0TXL5")} onClick={() => saveFavorite(dismissDiscoveryContent(DiscoveryContent.FAVORITES_GUILD_SUGGESTIONS))}>
            <XSmallIcon size="xs" />
          </button>
        </Tooltip>
      </div>
      <ul>{rows.map((row) => <Suggestion key={row.id} row={row} />)}</ul>
    </section>
    {divider && <div className="fav_divider" />}
  </>;
}
