import { useEffect, useMemo, type ReactNode } from "react";
import { Button, Popout, Text, Tooltip, type PopoutProps } from "@/components/common";
import { canOpenGameProfile, type GameRecord } from "@/discord/games";
import { t } from "@/i18n";
import type { TagHandler } from "@/i18n/format";
import { GameControllerIcon, XSmallIcon } from "@/icons";
import { useGameRecords } from "@/stores/actions/statusGames";
import { useCurrentUser } from "@/stores/user";
import { gameAssetURL } from "@/views/gameProfile/media";
import { openAlert } from "@/views/menus/alert";
import { openGameProfile } from "@/views/gameProfile/open";
import { questThemedAsset, type Quest } from "./data";
import { packageTitle } from "./instructions";
import { useQuestTheme } from "./QuestParts";
import "./questModals.css";

const SHEET_SIZE = 10;
export const sheetColumns = (count: number) => count === 5 || count > 8 ? 5 : 4;
const emptySlots = (count: number) => count <= 4 ? 4 - count : count === 5 ? 0 : (count <= 8 ? 8 : SHEET_SIZE) - count;

function GameSheet({ quest, ids, onClose }: { quest: Quest; ids: string[]; onClose: () => void }) {
  const records = useGameRecords(ids), adult = useCurrentUser()?.nsfw_allowed, theme = useQuestTheme();
  const entries = ids.map((id) => records.get(id));
  const loading = entries.some((entry) => !entry || !entry.game && entry.retryAt == null);
  const failed = entries.some((entry) => entry?.retryAt != null);
  const games = entries.map((entry) => entry?.game).filter((game): game is GameRecord => !!game && canOpenGameProfile(game, adult)).slice(0, SHEET_SIZE);
  const broken = !games.length && (failed || !loading);
  useEffect(() => {
    if (!broken) return;
    onClose();
    openAlert({ title: t("iE/uSw"), body: t("G6SnvT"), confirmText: t("cpT0Cq") });
  }, [broken, onClose]);
  const tile = questThemedAsset(quest.id, quest.config.assets, "game_tile", theme);
  return <div className="quest-sheet" role="dialog" aria-label={packageTitle(quest)} aria-busy={loading && !games.length}>
    <header>
      <div>{tile && <img src={tile} alt={quest.config.messages.game_title} />}
        <div><Text variant="body-sm/semibold" color="text-strong">{packageTitle(quest)}</Text><Text variant="body-sm/normal" color="text-muted">{t("VgN1Bn")}</Text></div>
      </div>
      <Button variant="icon-only" size="small" icon={XSmallIcon} aria-label={t("cpT0Cq")} onClick={onClose} />
    </header>
    <div className="quest-sheet-grid" data-wide={sheetColumns(games.length) === 5}>
      {games.map((game) => {
        const cover = gameAssetURL(game.id, game.media?.cover, 96);
        return <Tooltip key={game.id} text={game.name}><button className="quest-sheet-game wc-focus-ring" aria-label={game.name} onClick={() => openGameProfile(game.id, { game })}>
          {cover ? <img src={cover} alt="" /> : <GameControllerIcon size="lg" aria-hidden />}
        </button></Tooltip>;
      })}
      {Array.from({ length: emptySlots(games.length) }, (_, index) => <div key={index} className="quest-sheet-empty" />)}
    </div>
  </div>;
}

type Trigger = PopoutProps["children"];

export function EligibleGames({ quest, children, render }: { quest: Quest; children?: Trigger; render?: (link: TagHandler) => ReactNode }) {
  const applications = quest.config.task_config_v2?.tasks.PLAY_ON_DESKTOP?.applications;
  const ids = useMemo(() => applications?.map((app) => app.id) ?? [], [applications]);
  const popout = (target: Trigger, key?: string) => <Popout key={key} position="top" spacing={20} ignoreModalClicks
    renderPopout={({ closePopout }) => <GameSheet quest={quest} ids={ids} onClose={closePopout} />}>{target}</Popout>;
  if (!render) return children && popout(children);
  return render((text, key) => popout(<button className="anchor anchorUnderlineOnHover" type="button">{text}</button>, key));
}
