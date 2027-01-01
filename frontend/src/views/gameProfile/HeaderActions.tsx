import { useEffect, type ComponentType } from "react";
import { Button, ContextMenu, Popout, Tooltip, type MenuEntry } from "@/components/common";
import type { GameRecord } from "@/discord/games";
import { showToast } from "@/extensions/registry";
import { t, type MessageKey } from "@/i18n";
import { AnalyticsIcon, HeartIcon, IdIcon, JoystickIcon, LinkIcon, MoreHorizontalIcon, PlusLargeIcon, RotateIcon, ThumbsUpIcon, type IconProps } from "@/icons";
import { getCurrentUserId, useCurrentUser } from "@/stores/user";
import { isDeveloperMode, useUserSetting } from "@/stores/userSettings";
import { copyText } from "@/views/menus/shared";
import { useApplicationChoices } from "@/views/profile/boardChoicesData";
import { boardKey, canAddBoardGame, gameLimits, readBoard, toggleBoardApplication, toggleBoardGame, type BoardGameType } from "@/views/profile/boardDraft";
import { saveBoard } from "@/views/profile/boardEditor";
import type { ProfileWidget } from "@/views/profile/contentTypes";
import { loadProfile, useProfileStore } from "@/views/profile/profileStore";
import { officialApplicationId } from "./LinkAccount";

const lists: { type: BoardGameType; add: MessageKey; remove: MessageKey; icon: ComponentType<IconProps> }[] = [
  { type: "favorite_games", add: "fgmitg", remove: "TSGNQY", icon: HeartIcon },
  { type: "played_games", add: "0xIVLR", remove: "iN9ShA", icon: ThumbsUpIcon },
  { type: "current_games", add: "G0c4En", remove: "h00srf", icon: RotateIcon },
  { type: "want_to_play_games", add: "UuBS4K", remove: "MB8XLq", icon: JoystickIcon },
];
const maxWidgets = 10;

function useOwnBoard(userId: string) {
  useProfileStore((state) => state.v);
  const entry = useProfileStore.getState().profiles.get(`${userId}:`);
  useEffect(() => { void loadProfile(userId, undefined, false, "modal"); }, [userId]);
  const profile = entry?.refreshing || entry?.failed ? undefined : entry?.profile;
  return { profile, widgets: profile && readBoard(profile.widgets) };
}

function ProfileMenu({ game, userId, onClose }: { game: GameRecord; userId: string; onClose: () => void }) {
  const { profile, widgets } = useOwnBoard(userId);
  const { applications } = useApplicationChoices(true, false);
  const full = t("PnKwcR", { maxWidgets });
  const stored = widgets ?? [];
  const boardFull = stored.length >= maxWidgets;
  async function save(change: (widgets: ProfileWidget[]) => ProfileWidget[] | undefined) {
    if (!profile || !widgets || getCurrentUserId() !== userId) return;
    const next = change(widgets);
    if (!next) return showToast(full, { kind: "error" });
    if (next === widgets) return;
    try { await saveBoard(profile, next); }
    catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) showToast(t("84MExs"), { kind: "error" });
    }
  }
  const items: MenuEntry[] = [];
  const candidates = new Set([...applications.map(({ app }) => app.id), ...stored.flatMap(({ data }) => data.type === "application" ? [data.application_id] : [])]);
  const appId = [game.id, officialApplicationId(game)].find((id) => id && candidates.has(id));
  if (appId) {
    const added = stored.some(({ data }) => boardKey(data) === `application:${appId}`);
    items.push({ type: "item", id: "game-profile-app-widget", label: t(added ? "Ktb1n8" : "Xp6iZt", { name: game.name }), icon: AnalyticsIcon,
      subtext: !added && boardFull ? full : undefined, disabled: !widgets || (!added && boardFull),
      action: () => void save((current) => toggleBoardApplication(current, appId)) });
  }
  if (canAddBoardGame(game)) for (const { type, add, remove, icon } of lists) {
    const data = stored.find((widget) => widget.data.type === type)?.data;
    const games = data && "games" in data ? data.games : undefined;
    const added = games?.some((entry) => entry.game_id === game.id) ?? false;
    const listFull = !added && games != null && games.length >= gameLimits[type];
    const noRoom = !added && !games && boardFull;
    items.push({ type: "item", id: `game-profile-add-${type}`, label: t(added ? remove : add), icon,
      subtext: noRoom ? full : listFull ? t("86OoiH") : undefined, disabled: !widgets || listFull || noRoom,
      action: () => void save((current) => toggleBoardGame(current, type, game.id)) });
  }
  return <ContextMenu inline aria-label={t("sidPSo")} onClose={onClose} items={items} />;
}

export function GameHeaderActions({ game }: { game: GameRecord }) {
  const userId = useCurrentUser()?.id;
  const developer = useUserSetting(isDeveloperMode);
  const canAdd = canAddBoardGame(game) || officialApplicationId(game) != null;
  return <div className="gameProfileHeaderActions">
    {userId && canAdd && <Popout position="right" align="top" renderPopout={({ closePopout }) =>
      <ProfileMenu game={game} userId={userId} onClose={closePopout} />}>
      <Button variant="overlay-secondary" size="small" icon={PlusLargeIcon}>{t("sidPSo")}</Button>
    </Popout>}
    <Tooltip text={t("WqhZss")} labelChild={false}><Button variant="overlay-secondary" size="small" icon={LinkIcon} aria-label={t("WqhZss")}
      onClick={() => copyText(`https://discord.com/games/${game.id}`, t("+5kSoW"))} /></Tooltip>
    {developer && <Tooltip text={t("UKOtz+")} labelChild={false}><span><Popout position="right" align="top" renderPopout={({ closePopout }) => <ContextMenu inline aria-label={t("PNeFgW")} onClose={closePopout}
      items={[{ type: "item", id: "game-profile-copy-id", label: t("SHQGPj"), icon: IdIcon, action: () => copyText(game.id) }]} />}>
      <Button variant="overlay-secondary" size="small" icon={MoreHorizontalIcon} aria-label={t("UKOtz+")} />
    </Popout></span></Tooltip>}
  </div>;
}
