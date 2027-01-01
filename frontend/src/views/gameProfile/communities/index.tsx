import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { Button, ContextMenu, Heading, Popout, Scroller, Text, Tooltip } from "@/components/common";
import { getUserExperimentBucket, useExperimentStore } from "@/stores/experiments";
import { isJoinedGuild, useGuild } from "@/stores/guild";
import { previewGameCommunity } from "@/stores/actions/lurking";
import { useLurkingStore } from "@/stores/lurking";
import { showToast } from "@/extensions/registry";
import { getCurrentUserId, useUserStore } from "@/stores/user";
import { getLocale, t, useLocale } from "@/i18n";
import { GridSquareIcon, LanguageIcon, ListBulletsIcon } from "@/icons";
import { murmurhash3 } from "@/utils/murmurhash";
import { createNonce } from "@/utils/snowflake";
import { guildIconURL } from "@/utils/cdn";
import { CommunityBadge, GuildCounts } from "@/views/guilds/Community";
import { InvitePreview } from "@/markdown/InvitePreview";
import { openModal } from "@/views/menus/shared";
import {
  fetchGameCommunityGuilds, fetchGameCommunityInvite, filteredGameCommunityGuilds,
  gameCommunityGuilds, gameCommunityInviteCode, gameCommunityLocales,
  toggleGameCommunityLocale, useGameCommunityStore,
  validGameCommunityInvite, type GameCommunityGuild,
} from "@/stores/gameCommunities";
import type { GameRecord } from "@/discord/games";
import { Placeholder, SectionTitle } from "../ProfileShelf";
import "./communities.css";

const communitiesExperiment = murmurhash3("2026-09-game-profiles-v3-communities-tab");
const noGuilds: readonly string[] = [];

interface CommunitiesProps {
  game: GameRecord;
  onClose: () => void;
}

export function useGameCommunitiesAvailable(game: GameRecord): boolean {
  useExperimentStore((state) => state.v);
  return (game.community_guild_ids?.length ?? 0) >= 3 && getUserExperimentBucket(communitiesExperiment) === 1;
}

function CommunityPlaceholder() {
  return <div className="game-community-placeholder" aria-hidden><Placeholder /><span><Placeholder /><Placeholder /><Placeholder /></span></div>;
}

function GuildInfo({ guild, aside }: { guild: GameCommunityGuild; aside?: boolean }) {
  return <div className="game-community-info">
    {guild.icon && <img className="game-community-icon" src={guildIconURL(guild, 96)} alt={t("xm6W9D", { guildName: guild.name })} draggable={false} />}
    <div className="game-community-copy">
      <div className="game-community-name"><CommunityBadge guild={guild} /><Heading level={3} variant="heading-sm/semibold" color="text-default" lineClamp={1}>{guild.name}</Heading></div>
      {guild.description?.trim() && <Text variant="body-sm/medium" color="text-muted" lineClamp={2}>{guild.description}</Text>}
      {!aside && <GuildCounts guild={guild} />}
    </div>
    {aside && <GuildCounts guild={guild} />}
  </div>;
}

function CommunityCard({ guild, list, onClose, game, loadId }: {
  guild: GameCommunityGuild; list: boolean; onClose: () => void; game: GameRecord; loadId: string;
}) {
  useGuild(guild.id);
  const member = isJoinedGuild(guild.id);
  const busy = useLurkingStore((state) => state.pending.has(guild.id));
  function preview() {
    if (busy) return;
    const generation = useLurkingStore.getState().generation;
    onClose();
    void previewGameCommunity(guild.id, game, loadId).catch((error: unknown) => {
      if (generation !== useLurkingStore.getState().generation || error instanceof DOMException && error.name === "AbortError") return;
      showToast(error instanceof Error ? error.message : t("+XstB0"), { kind: "error" });
    });
  }
  return <button className="game-community-card" disabled={busy} onClick={preview} aria-label={t(member ? "AEfs1D" : "TUZ50q", { guildName: guild.name })}>
    <GuildInfo guild={guild} aside={list} />
  </button>;
}

function LocaleFilter({ gameId, locales }: { gameId: string; locales: string[] }) {
  const state = useGameCommunityStore();
  const language = useLocale();
  const labels = useMemo(() => {
    const names = new Intl.DisplayNames([language], { type: "language" });
    return locales.map((locale) => ({ locale, label: locale === "en-US" ? t("LQLMGP") : names.of(locale) ?? locale })).sort((a, b) => a.label.localeCompare(b.label, getLocale()));
  }, [locales, language]);
  const excluded = state.localeGameId === gameId ? state.excludedLocales : new Set<string>();
  const checkedCount = locales.filter((locale) => !excluded.has(locale)).length;
  return <Tooltip text={t("OlOHDH")} labelChild={false}><span><Popout position="bottom" align="right" renderPopout={({ closePopout }) => <ContextMenu
    aria-label={t("OlOHDH")} onClose={closePopout} items={labels.map(({ locale, label }) => ({
      type: "checkbox", id: locale, label, checked: !excluded.has(locale), disabled: !excluded.has(locale) && checkedCount === 1,
      action: () => toggleGameCommunityLocale(gameId, locale, locales),
    }))} />}
  ><Button variant="icon-only" size="small" icon={LanguageIcon} aria-label={t("OlOHDH")} /></Popout></span></Tooltip>;
}

export function GameCommunities({ game, onClose }: CommunitiesProps) {
  const state = useGameCommunityStore();
  const [loadId] = useState(createNonce);
  const ids = game.community_guild_ids ?? noGuilds;
  const idKey = ids.join(",");
  useEffect(() => { void fetchGameCommunityGuilds(ids).catch(() => {}); }, [idKey, state.generation]);
  const guilds = useMemo(() => gameCommunityGuilds(ids), [idKey, state.v, state.generation]);
  const locales = useMemo(() => gameCommunityLocales(guilds), [guilds]);
  const filtered = filteredGameCommunityGuilds(game.id, guilds);
  const loading = ids.length > 0 && ids.some((id) => !state.guilds.has(id) || state.guilds.get(id)?.status === "loading");
  const failed = ids.some((id) => state.guilds.get(id)?.status === "error");
  return <Scroller className="game-communities" type="auto">
    <div className="game-community-nav-spacer" aria-hidden />
    <section className="game-community-section">
      <header className="game-community-heading">
        <Heading variant="heading-lg/medium">{t("r6bvTh")}</Heading>
        <div className="game-community-controls">
          {locales.length >= 2 && <LocaleFilter gameId={game.id} locales={locales} />}
          <div role="group" aria-label={t("mFMDSq")}>
            <Tooltip text={t("VGRZh7")}><Button variant="icon-only" size="small" icon={GridSquareIcon} aria-label={t("VGRZh7")} aria-pressed={state.layout === "grid"} onClick={() => useGameCommunityStore.setState({ layout: "grid" })} /></Tooltip>
            <Tooltip text={t("NJFr+g")}><Button variant="icon-only" size="small" icon={ListBulletsIcon} aria-label={t("NJFr+g")} aria-pressed={state.layout === "list"} onClick={() => useGameCommunityStore.setState({ layout: "list" })} /></Tooltip>
          </div>
        </div>
      </header>
      <div className={`game-community-results game-community-${state.layout}`} aria-busy={loading}>
        {loading && !guilds.length ? Array.from({ length: 8 }, (_, index) => <div key={index} className="game-community-skeleton" style={{ "--placeholder-delay": `${index * 150}ms` } as CSSProperties}><CommunityPlaceholder /></div>) :
          filtered.map((guild) => <CommunityCard key={guild.id} guild={guild} list={state.layout === "list"} game={game} loadId={loadId} onClose={onClose} />)}
      </div>
      {failed && <div className="game-community-error" role="alert"><Text color="text-feedback-critical">{t("+XstB0")}</Text><Button variant="secondary" size="small" onClick={() => void fetchGameCommunityGuilds(ids).catch(() => {})}>{t("hxmQ/e")}</Button></div>}
    </section>
  </Scroller>;
}

export function GameCommunityOverview({ game, onClose }: CommunitiesProps) {
  useUserStore((state) => state.v);
  const state = useGameCommunityStore();
  const code = gameCommunityInviteCode(game);
  const entry = code == null ? undefined : state.invites.get(code);
  const invite = validGameCommunityInvite(entry?.invite) ? entry.invite : null;
  const guild = invite?.guild;
  useGuild(guild?.id);
  const member = isJoinedGuild(guild?.id);
  useEffect(() => { if (code) void fetchGameCommunityInvite(code); }, [code, state.generation]);
  if (!guild || !invite) return code && (!entry || entry.status === "loading") ? <section className="game-community-overview" aria-busy aria-label={t("pfChQr")}>
    <Placeholder className="game-community-placeholder-title" />
    <div className="game-community-overview-card"><CommunityPlaceholder /><Placeholder className="game-community-placeholder-button" /></div>
  </section> : null;
  function openInvite() {
    const account = getCurrentUserId();
    if (!account || !code) return;
    onClose();
    openModal((close) => <InvitePreview code={code} account={account} close={close} />);
  }
  return <section className="game-community-overview">
    <SectionTitle>{t("U2N+ci")}</SectionTitle>
    <div className="game-community-overview-card">
      <GuildInfo guild={{ ...guild, approximate_presence_count: invite.approximate_presence_count, approximate_member_count: invite.approximate_member_count }} />
      <Button variant="secondary" fullWidth aria-label={t(member ? "lQqwQi" : "8rL1QB", { guildName: guild.name })} onClick={openInvite}>{t(member ? "cEnaWx" : "XpeFYr")}</Button>
    </div>
  </section>;
}
