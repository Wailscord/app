import { useMemo, useState } from "react";
import { Modal, SearchBar, Text } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t, tx } from "@/i18n";
import { navigate } from "@/router";
import { useGuilds } from "@/stores/guild";
import { orderedFolders } from "@/stores/actions/guildFolderOrder";
import { getGuildFolders, getGuildPositions, useUserSettingsStore } from "@/stores/userSettings";
import { guildIconURL } from "@/utils/cdn";
import { guildAcronym } from "@/views/guilds/ordering";
import { closeSettings } from "@/views/settings/store";
import { boostLevelName } from "./model";
import "./manage.css";

export function BoostGuildIcon({ guild, size }: { guild: Guild; size: number }) {
  const src = guildIconURL(guild, size * 2);
  return src ? <img className="boostGuildIcon" width={size} height={size} src={src} alt="" /> :
    <span className="boostGuildIcon" style={{ width: size, height: size }} aria-hidden>{guildAcronym(guild.name).slice(0, 4)}</span>;
}

export function matchesInOrder(query: string, name: string): boolean {
  let from = 0;
  for (const letter of query.toLowerCase()) {
    const at = name.toLowerCase().indexOf(letter, from);
    if (at < 0) return false;
    from = at + 1;
  }
  return true;
}

interface BoostServerPickerProps { transfer?: boolean; selectedGuildIds?: string[]; onClose(): void; onSelect(guild: Guild): void }
export function BoostServerPicker({ transfer = false, selectedGuildIds = [], onClose, onSelect }: BoostServerPickerProps) {
  const [query, setQuery] = useState("");
  const guilds = useGuilds();
  const settings = useUserSettingsStore((state) => state.v);
  const ordered = useMemo(() => {
    const byId = new Map(guilds.map((guild) => [guild.id, guild]));
    return orderedFolders([...byId.keys()], getGuildFolders(), getGuildPositions()).flatMap((folder) => folder.guildIds.map((id) => byId.get(id)));
  }, [guilds, settings]);
  const matches = ordered.filter((guild): guild is Guild => !!guild && !guild.features.includes("HUB") &&
    !selectedGuildIds.includes(guild.id) && matchesInOrder(query, guild.name));
  function discover() {
    onClose();
    closeSettings();
    navigate("/discovery/servers");
  }
  return <Modal title={t(transfer ? "IB13DV" : "cQYceV")} onClose={onClose} className="boostServerPicker">
    <div className="boostServerSearch"><SearchBar query={query} onChange={setQuery} onClear={() => setQuery("")} placeholder={t("vf3ZTa")} aria-label={t("vf3ZTa")} /></div>
    {!matches.length && <Text variant="body-md/normal" className="boostServerEmpty">{ordered.length ? t("w3GLl9") :
      tx("E3tB6+", { publicGuildDirectoryHook: (children, key) => <button key={key} type="button" className="guildBoostLearn" onClick={discover}>{children}</button> })}</Text>}
    {matches.map((guild) => <button type="button" key={guild.id} className="boostServerOption" onClick={() => onSelect(guild)}>
      <BoostGuildIcon guild={guild} size={32} />
      <span><Text tag="span" variant="body-md/normal">{guild.name}</Text><Text tag="span" variant="body-xs/normal" color="text-muted">{boostLevelName(guild.premium_tier ?? 0)}</Text></span>
      <Text tag="span" variant="body-sm/medium" color="text-overlay-light">{t(transfer ? "dUgaF8" : "Uj0md3")}</Text>
    </button>)}
  </Modal>;
}
