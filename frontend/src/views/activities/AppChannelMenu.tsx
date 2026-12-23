import { useLayoutEffect, useMemo, useRef, type ComponentType } from "react";
import { AnchoredLayer, ContextMenu, Text, type MenuEntry } from "@/components/common";
import { useModalOpen } from "@/components/common/Modal";
import { useContextMenuOpen } from "@/components/common/menu/host";
import type { MainActivityApplication, MainActivityMenuItem, MainActivityPrompt } from "@/discord/mainActivity";
import { t } from "@/i18n";
import * as Icons from "@/icons";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { AppChannelAnchor } from "./AppChannelAnchor";

const icons = new Map<string, ComponentType<Icons.IconProps>>([
  ["add", Icons.PlusLargeIcon], ["remove", Icons.MinusIcon], ["check", Icons.CheckmarkLargeIcon],
  ["close", Icons.XLargeIcon], ["copy", Icons.CopyIcon], ["link", Icons.LinkIcon], ["edit", Icons.PencilIcon],
  ["delete", Icons.TrashIcon], ["share", Icons.ShareIcon], ["download", Icons.DownloadIcon],
  ["upload", Icons.UploadIcon], ["send", Icons.SendMessageIcon], ["refresh", Icons.RefreshIcon],
  ["retry", Icons.RetryIcon], ["exit", Icons.DoorExitIcon], ["search", Icons.MagnifyingGlassIcon],
  ["filter", Icons.FilterIcon], ["settings", Icons.SettingsIcon], ["wrench", Icons.WrenchIcon],
  ["home", Icons.HomeIcon], ["compass", Icons.CompassIcon], ["globe", Icons.GlobeEarthIcon],
  ["more", Icons.MoreHorizontalIcon], ["info", Icons.CircleInformationIcon],
  ["question", Icons.CircleQuestionIcon], ["warning", Icons.WarningIcon], ["bug", Icons.BugIcon],
  ["shield", Icons.ShieldIcon], ["lock", Icons.LockIcon], ["eye", Icons.EyeIcon],
  ["eye_slash", Icons.EyeSlashIcon], ["bell", Icons.BellIcon], ["bell_slash", Icons.BellSlashIcon],
  ["clock", Icons.ClockIcon], ["calendar", Icons.CalendarIcon], ["image", Icons.ImageIcon],
  ["video", Icons.VideoIcon], ["file", Icons.FileIcon], ["folder", Icons.FolderIcon], ["book", Icons.BookIcon],
  ["clipboard", Icons.ClipboardListIcon], ["list", Icons.ListBulletsIcon], ["inbox", Icons.InboxIcon],
  ["tag", Icons.TagIcon], ["bookmark", Icons.BookmarkIcon], ["flag", Icons.FlagIcon], ["star", Icons.StarIcon],
  ["heart", Icons.HeartIcon], ["microphone", Icons.MicrophoneIcon], ["play", Icons.PlayIcon],
  ["pause", Icons.PauseIcon], ["user", Icons.UserIcon], ["chat", Icons.ChatIcon], ["crown", Icons.CrownIcon],
  ["trophy", Icons.TrophyIcon], ["medal", Icons.MedalIcon], ["game_controller", Icons.GameControllerIcon],
  ["dice", Icons.DiceIcon], ["puzzle", Icons.PuzzlePieceIcon], ["sparkles", Icons.SparklesIcon],
  ["gift", Icons.GiftIcon], ["fire", Icons.FireIcon], ["lightbulb", Icons.LightbulbIcon],
  ["robot", Icons.RobotIcon], ["paint_palette", Icons.PaintPaletteIcon],
]);

interface Props {
  app: MainActivityApplication;
  menu: Extract<MainActivityPrompt, { type: "menu" }>["menu"];
  choose(id: string): void;
  cancel(): void;
}

function menuEntries(items: MainActivityMenuItem[], choose: Props["choose"]): MenuEntry[] {
  const rows: MenuEntry[] = [];
  for (const [index, item] of items.entries()) {
    if (item.type === "separator") {
      if (rows.length && rows.at(-1)?.type !== "separator") rows.push({ type: "separator" });
      continue;
    }
    const Icon = item.icon && icons.get(item.icon);
    const row = {
      id: String(index), color: item.color, disabled: item.disabled,
      label: <span className="appChannelMenuLabel">{Icon && <Icon aria-hidden size="sm" />}<bdi>{item.label}</bdi></span>,
      subtext: item.subtext && <bdi>{item.subtext}</bdi>,
    };
    const action = () => choose(item.id);
    if (item.type === "checkbox" || item.type === "radio") {
      rows.push({ ...row, type: item.type, checked: !!item.checked, action });
    } else if (item.items?.length) {
      rows.push({ ...row, type: "item", children: menuEntries(item.items, choose) });
    } else {
      rows.push({ ...row, type: "item", action, keepOpen: true });
    }
  }
  if (rows.at(-1)?.type === "separator") rows.pop();
  return rows;
}

export function AppChannelMenu({ app, menu, choose, cancel }: Props) {
  const anchor = useRef<HTMLSpanElement>(null);
  const modal = useModalOpen();
  const otherMenu = useContextMenuOpen();
  const privateMode = useStreamerMode(hidePersonalInformation);
  const blocked = modal || otherMenu || privateMode || document.hidden;
  const entries = useMemo(() => menuEntries(menu.items, choose), [menu, choose]);
  useLayoutEffect(() => {
    if (blocked) { cancel(); return; }
    function visibility() { if (document.hidden) cancel(); }
    document.addEventListener("visibilitychange", visibility);
    return () => document.removeEventListener("visibilitychange", visibility);
  }, [blocked, cancel]);
  if (blocked) return null;
  return <>
    <AppChannelAnchor ref={anchor} point={menu} />
    <AnchoredLayer target={anchor} position="right" align="start" clampHeight className="menuLayer">
      {() => <div className="menu flexible appChannelMenu">
        <header>
          <Text variant="body-md/semibold"><span className="appChannelDialogTag">{t("9RNkeF")}</span> <bdi>{app.name}</bdi></Text>
          <Text variant="body-xs/normal" color="text-subtle">{t("qSHshq")}: <bdi>{app.id}</bdi></Text>
          <Text variant="body-xs/normal" color="text-subtle">Your selection goes to this app.</Text>
        </header>
        <ContextMenu inline items={entries} aria-label={app.name} onClose={() => choose("")} />
      </div>}
    </AnchoredLayer>
  </>;
}
