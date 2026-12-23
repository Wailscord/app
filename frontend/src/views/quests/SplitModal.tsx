import type { ReactNode } from "react";
import { Browser } from "@wailsio/runtime";
import { Button, Modal, Spinner, Text, Tooltip, cx } from "@/components/common";
import { t } from "@/i18n";
import { LinkExternalMediumIcon, LinkIcon } from "@/icons";
import { copyText } from "@/views/menus/shared";
import { questThemedAsset, sponsorLink, type Quest } from "./data";
import { questTitle, sponsorSubtitle } from "./instructions";
import { QuestHeroArt, useQuestTheme } from "./QuestParts";

export function openSponsor(quest: Quest) {
  const link = sponsorLink(quest.config.cta_config?.link);
  if (link) void Browser.OpenURL(link);
}
export const sponsorLabel = (quest: Quest) => quest.config.cta_config?.button_label ?? quest.config.messages.game_title;
export const isShareable = (quest: Quest) => quest.config.share_policy !== "not_shareable";
export const copyQuestLink = (quest: Quest) => copyText(`https://discord.com/quests/${quest.id}`, t("+5kSoW"));

export function SplitModal({ quest, label, tall = false, loading = false, share = true, children, onClose }: {
  quest: Quest; label: string; tall?: boolean; loading?: boolean; share?: boolean; children: ReactNode; onClose: () => void;
}) {
  const theme = useQuestTheme(), { game_title: name } = quest.config.messages;
  const logo = questThemedAsset(quest.id, quest.config.assets, "logotype", theme), tile = questThemedAsset(quest.id, quest.config.assets, "game_tile", theme);
  return <Modal size="dynamic" className={cx("quest-split", tall && "quest-split-task")} aria-label={loading ? t("ZTNur7") : label} onClose={onClose}>
    <div className="quest-split-panels" aria-busy={loading}>
      {loading ? <div className="quest-split-loading"><Spinner /></div> : <>
        <div className="quest-split-left">{children}</div>
        <div className="quest-split-right">
          <div className="quest-split-hero"><QuestHeroArt quest={quest} playing /></div>
          <div className="quest-split-logo">{logo && <img src={logo} alt={t("rtm15P", { name })} />}</div>
          <div className="quest-split-partner">
            <div><Text tag="h3" variant="heading-sm/semibold" color="text-strong">{questTitle(quest)}</Text><Text variant="body-sm/medium" color="text-subtle">{sponsorSubtitle(quest)}</Text></div>
            {tile && <img src={tile} alt={t("rtm15P", { name })} />}
          </div>
          <div className="quest-split-actions">
            {share && isShareable(quest) && <Tooltip text={t("WmfZHZ")}><Button variant="secondary" size="small" icon={LinkIcon} aria-label={t("WmfZHZ")} onClick={() => copyQuestLink(quest)} /></Tooltip>}
            <Button size="small" fullWidth icon={LinkExternalMediumIcon} iconPosition="end" onClick={() => openSponsor(quest)}>{sponsorLabel(quest)}</Button>
          </div>
        </div>
      </>}
    </div>
  </Modal>;
}
