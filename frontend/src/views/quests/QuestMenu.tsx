import type { ComponentProps } from "react";
import { ContextMenu, Popout, type MenuEntry } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { LinkExternalMediumIcon, LinkIcon, QuestsIcon } from "@/icons";
import { navigate } from "@/router";
import { dismissQuest } from "@/stores/quests";
import type { Quest } from "./data";
import { openDisclosure } from "./dialogs";
import { copyQuestLink, isShareable, openSponsor, sponsorLabel } from "./SplitModal";
import { canDismissFrom, type QuestSurface } from "./state";

export function questMenu(quest: Quest, surface: QuestSurface, options: { more?: boolean; disclosure?: boolean } = {}): MenuEntry[] {
  const { more = true, disclosure = true } = options;
  const minor: MenuEntry[] = [];
  if (more) minor.push({ type: "item", id: "learn-more", label: t("Ws2Bl+"), icon: QuestsIcon, action: () => navigate("/quest-home") });
  if (disclosure) minor.push({ type: "item", id: "display-disclosure", label: t("GcsZKJ"), action: () => openDisclosure(quest, surface) });
  if (canDismissFrom(surface)) minor.push({ type: "item", id: "hide-entrypoint", label: t("NN79E9"), subtext: t("RK9gxo"),
    action: () => void dismissQuest(quest.id, surface).catch((error: unknown) => showToast(error instanceof Error ? error.message : t("xSCvBf"), { kind: "error" })) });
  const major: MenuEntry[] = [{ type: "item", id: "play-game", label: sponsorLabel(quest), icon: LinkExternalMediumIcon, action: () => openSponsor(quest) }];
  if (isShareable(quest)) major.push({ type: "item", id: "share-link", label: t("RDE0Sc"), icon: LinkIcon, action: () => copyQuestLink(quest) });
  return minor.length ? [{ type: "group", items: major }, { type: "separator" }, { type: "group", items: minor }] : major;
}

export function QuestMenu({ quest, surface, more, disclosure, children }: {
  quest: Quest; surface: QuestSurface; more?: boolean; disclosure?: boolean; children: ComponentProps<typeof Popout>["children"];
}) {
  return <Popout position="bottom" align="right" animation="none" renderPopout={({ closePopout }) =>
    <ContextMenu inline variant="fixed" aria-label={t("ogxXGq")} items={questMenu(quest, surface, { more, disclosure })} onClose={closePopout} />}>{children}</Popout>;
}
