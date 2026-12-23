import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button, Text, Tooltip } from "@/components/common";
import { canOpenGameProfile, type ApplicationRecord, type GameRecord } from "@/discord/games";
import type { Channel } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t, tx } from "@/i18n";
import { ForumIcon, GameControllerIcon, MagnifyingGlassIcon, UnknownGameIcon } from "@/icons";
import { gameForum } from "@/stores/actions/forumCreate";
import { getCachedGame, useGameRecord } from "@/stores/actions/statusGames";
import { isApplicationRestricted } from "@/stores/applications";
import { getChannel, isModeratorReportChannel } from "@/stores/channel";
import { canReadHistory, useAccess } from "@/stores/channelAccess";
import { useGameApplicationCommands } from "@/stores/gameApplications";
import { getSelectedChannelId } from "@/stores/selected";
import { canPostExpression } from "@/stores/stickerAccess";
import { getCurrentUser, useCurrentUser } from "@/stores/user";
import { applicationIconURL } from "@/utils/cdn";
import { snowflake } from "@/utils/snowflake";
import { useMessageApplication } from "@/views/chat/accessories/AppDirectoryEmbeds";
import { currentEmojiPackScope, useEmojiPackScope } from "@/views/chat/emojiPackTarget";
import { gameAssetURL } from "@/views/gameProfile/media";
import { openGameProfile } from "@/views/gameProfile/open";
import { openModal } from "@/views/menus/shared";
import { GamePostModal } from "./GamePostModal";
import "./gamePosts.css";

function officialApp(game: GameRecord) {
  return game.linked_applications?.find(link => link.type === 2)?.id;
}

function GameIcon({ game, app }: { game: GameRecord; app?: ApplicationRecord }) {
  const url = app?.icon ? applicationIconURL(app.id, app.icon, 64) : gameAssetURL(game.id, game.media?.icon, 48);
  return <Tooltip text={game.name}><button className="gamePostProfile wc-focus-ring" aria-label={game.name} onClick={() => {
    if (getCachedGame(game.id) === game && canOpenGameProfile(game, getCurrentUser()?.nsfw_allowed === true)) openGameProfile(game.id, { game });
  }}>{url ? <img src={url} alt="" /> : <UnknownGameIcon size="md" />}</button></Tooltip>;
}

function GameLink({ channel, app, modal }: { channel: Channel; app: ApplicationRecord; modal: boolean }) {
  const commands = useGameApplicationCommands(app.id);
  const request = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  useLayoutEffect(() => () => request.current?.abort(), [channel.id, app.id]);
  if (!commands.fetched) return null;
  if (commands.hasAlreadyLinked) return modal ? null : <li><GameControllerIcon size="sm" />{t("BSPpd4")}</li>;
  if (!commands.canStartAuthorization) return null;
  async function connect() {
    if (request.current) return;
    const controller = request.current = new AbortController();
    const assertCurrent = () => {
      const live = getChannel(channel.id), game = channel.game_id && getCachedGame(channel.game_id);
      if (!live || !gameForum(live) || live.game_id !== channel.game_id || live.guild_id !== channel.guild_id || !game ||
          getSelectedChannelId() !== live.id || !canReadHistory(live) || officialApp(game) !== app.id ||
          !canOpenGameProfile(game, getCurrentUser()?.nsfw_allowed === true) || isApplicationRestricted(app, getCurrentUser()?.nsfw_allowed)) {
        throw new DOMException(t("RW4lJz"), "AbortError");
      }
    };
    setBusy(true);
    try { await commands.startAuthorization({ signal: controller.signal, assertCurrent }); }
    catch (error) {
      if (!controller.signal.aborted && !(error instanceof DOMException && error.name === "AbortError")) showToast(t("+gWbn7"), { kind: "error" });
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return modal ? <div className="gamePostLink">
    <GameControllerIcon size="md" /><Text variant="body-sm/medium">{t("UHF2Zn")}</Text>
    <Button size="small" variant="secondary" disabled={busy} submitting={busy} onClick={connect}>{t("EBSaL4")}</Button>
  </div> : <li><GameControllerIcon size="sm" /><span>{tx("XZapWG", {
    $link: (children, key) => <button key={key} className="gamePostLinkText" disabled={busy} onClick={connect}>{children}</button>,
  })}</span></li>;
}

type Surface = "profile" | "empty" | "modal";
function Application({ channel, game, id, surface }: { channel: Channel; game: GameRecord; id: string; surface: Surface }) {
  const app = useMessageApplication(id, true), me = useCurrentUser();
  if (app && isApplicationRestricted(app, me?.nsfw_allowed)) return null;
  if (surface === "profile") return <GameIcon game={game} app={app} />;
  return app ? <GameLink channel={channel} app={app} modal={surface === "modal"} /> : null;
}

function GameDetails({ channel, id, surface }: { channel: Channel; id: string; surface: Surface }) {
  const game = useGameRecord(id), me = useCurrentUser();
  if (!game || !me || !canOpenGameProfile(game, me.nsfw_allowed === true)) return null;
  const application = officialApp(game);
  if (!snowflake(application)) return surface === "profile" ? <GameIcon game={game} /> : null;
  return <Application key={application} channel={channel} game={game} id={application} surface={surface} />;
}

function CreatePost({ channel, secondary }: { channel: Channel; secondary?: boolean }) {
  const scope = useEmojiPackScope(channel.id, channel.guild_id);
  const writable = useAccess(() => canPostExpression(getChannel(channel.id)));
  if (!writable || !scope || isModeratorReportChannel(channel)) return null;
  return <Button className="gamePostCreate" variant={secondary ? "secondary" : "brand"} onClick={() => {
    if (!currentEmojiPackScope(scope) || getSelectedChannelId() !== channel.id) return;
    openModal(close => <GamePostModal parent={channel} scope={scope} close={close}>
      {snowflake(channel.game_id) && <GameDetails channel={channel} id={channel.game_id} surface="modal" />}
    </GamePostModal>);
  }}>{t("QwW8zd")}</Button>;
}

export function GamePostHeader({ channel, children }: { channel: Channel; children: ReactNode }) {
  return <div className="gamePostHeaderBar">
    {snowflake(channel.game_id) && <GameDetails channel={channel} id={channel.game_id} surface="profile" />}
    {children}<CreatePost channel={channel} />
  </div>;
}

export function GamePostEmpty({ channel, tagCount }: { channel: Channel; tagCount: number }) {
  return tagCount ? <div className="forumEmpty gamePostEmpty">
    <Text variant="heading-lg/semibold">{t("lvPci0", { numTags: tagCount })}</Text>
    <Text variant="body-sm/normal">{t("nJzi8D", { numTags: tagCount })}</Text>
    <CreatePost channel={channel} secondary />
  </div> : <div className="forumEmpty gamePostEmpty">
    <Text variant="heading-xl/semibold">{t("NQechc")}</Text>
    <ul className="body-md/normal">
      <li><MagnifyingGlassIcon size="sm" />{t("y5Bork")}</li>
      <li><ForumIcon size="sm" />{t("b77nl3")}</li>
      {snowflake(channel.game_id) && <GameDetails channel={channel} id={channel.game_id} surface="empty" />}
    </ul>
  </div>;
}
