import { ContextMenu, Popout, Spinner, openContextMenu } from "@/components/common";
import { t } from "@/i18n";
import { MaximizeIcon } from "@/icons";
import { isDeveloperMode, isJoinedGuild, useGuild, useUserSetting } from "@/stores";
import type { DiscoverableGuild } from "@/stores/actions/guilds";
import { useLurkingStore } from "@/stores/lurking";
import { CommunityBadge, GuildArt, GuildCounts } from "@/views/guilds/Community";
import ServerProfile from "@/views/guilds/ServerProfile";
import { visitDiscoveredServer } from "@/views/guilds/visitDiscoveredServer";
import { copyText } from "@/views/menus/shared";

interface CardProps { guild: DiscoverableGuild; loadId: string; hub?: boolean }
export function DiscoveryCard({ guild, loadId, hub }: CardProps) {
  useGuild(guild.id);
  const developer = useUserSetting(isDeveloperMode);
  const busy = useLurkingStore((state) => state.pending.has(guild.id));
  const member = isJoinedGuild(guild.id);
  return <article className="discovery-card" onContextMenu={developer ? (event) => openContextMenu(event, (close) => <ContextMenu
    aria-label={t("ogxXGq")} onClose={close} items={[{ type: "item", id: "copy-server-id", label: t("94lLD7"), action: () => copyText(guild.id) }]} />) : undefined}>
    <button className="discovery-visit" disabled={busy} aria-busy={busy} onClick={() => visitDiscoveredServer(guild.id, loadId)} aria-label={t(member ? "AEfs1D" : "TUZ50q", { guildName: guild.name })}>
      <GuildArt guild={guild} discovery />
      <h3 className="heading-sm/semibold"><CommunityBadge guild={guild} /><span>{guild.name}</span></h3>
      <p className="body-sm/normal">{guild.description}</p>
      {!hub && <GuildCounts guild={guild} />}
    </button>
    {busy && <div className="discovery-pending"><Spinner type="pulsingEllipsis" /></div>}
    <Popout position="left" renderPopout={({ closePopout }) => <ServerProfile id={guild.id} name={guild.name} close={closePopout} />}>
      <button className="discovery-maximize" aria-label={`${t("M9wQ+f")}: ${guild.name}`}><MaximizeIcon size="xs" /></button>
    </Popout>
  </article>;
}
