import { useCallback, useLayoutEffect, useRef, useSyncExternalStore, type ComponentProps, type ComponentType, type CSSProperties, type ReactNode, type RefObject } from "react";
import { Clickable, ContextMenu, Heading, Popout, type MenuEntry } from "@/components/common";
import type { DirectoryApplication } from "@/discord/appDirectory";
import { t } from "@/i18n";
import { ArrowLargeLeftIcon, LinkIcon, MoreHorizontalIcon, type IconProps } from "@/icons";
import { appInstallURL, useAppInstallState } from "@/stores/actions/appInstall";
import { launcherAppCurrent } from "@/stores/launcherCatalog";
import { useUserStore } from "@/stores/user";
import { isDeveloperMode, useUserSetting } from "@/stores/userSettings";
import { applicationIconURL } from "@/utils/cdn";
import { rgbHex } from "@/utils/profileColors";
import { readableColor } from "@/utils/textContrast";
import { ReportApp } from "@/views/chat/message/ReportMessage";
import { openAppInstall, openAppStore } from "@/views/discoverApps/actions";
import { useManagementItems } from "@/views/menus/manageApp";
import { copyText, openModal } from "@/views/menus/shared";
import { useAvatarPalette } from "@/views/profile/useAvatarPalette";
import { getEffectiveTheme, subscribeAppearance } from "@/views/settings/prefs";
import { closeAppLauncher } from "./appLauncher";
import type { CommandTarget } from "./commandTargets";
import { builtinId, type LauncherData } from "./launcherData";

export function BackButton({ back }: { back(): void }) {
  return <Clickable className="launchIconButton launchBack wc-focus-ring" aria-label={t("ybUZql")} onClick={back}>
    <ArrowLargeLeftIcon size="sm" />
  </Clickable>;
}

interface AppProps { app: DirectoryApplication; target: CommandTarget; data: LauncherData }

function useAppMenu({ app, target, data }: AppProps) {
  const { testMode, developers } = data;
  const guildId = target.channel.guild_id;
  const manage = useManagementItems(data.groups.get(app.id), guildId, data.revision, closeAppLauncher);
  const owner = useUserStore((s) => s.authSession);
  const developer = useUserSetting(isDeveloperMode);
  const install = useAppInstallState(app);
  const current = () => launcherAppCurrent(app, testMode, developers);
  const actions: MenuEntry[] = [];
  if (app.storefront_available) actions.push({ type: "item", id: "store", label: t("kRvlKJ"), action: () => {
    if (current()) openAppStore(app, { guildId });
  } });
  if (install === "available") actions.push({ type: "item", id: "add", label: t("NgXl3C"), action: () => {
    if (current()) openAppInstall(app, guildId);
  } });
  actions.push(...manage);
  const report: MenuEntry[] = owner ? [{ type: "item", id: "report", label: t("jhJzez"), color: "danger",
    action: () => openModal((close) => <ReportApp app={app} owner={owner} source={{ entrypoint: "app_launcher", channelId: target.channel.id }} onClose={close} />) }] : [];
  const copy: MenuEntry[] = developer ? [{ type: "item", id: "copy-id", label: t("+NP/b2"), action: () => copyText(app.id, t("eNjAah")) }] : [];
  const items = [actions, report, copy].filter((group) => group.length).map((group): MenuEntry => ({ type: "group", items: group }));
  const link = app.embedded_surfaces?.includes(0) ? `https://discord.com/activities/${app.id}` : install === "available" ? appInstallURL(app) : undefined;
  return { items, link };
}

function IconButton({ label, icon: Icon, ...rest }: ComponentProps<typeof Clickable> & { label: string; icon: ComponentType<IconProps> }) {
  return <Clickable className="launchIconButton wc-focus-ring" aria-label={label} {...rest}><Icon size="sm" /></Clickable>;
}

export function AppControls(props: AppProps) {
  const { items, link } = useAppMenu(props);
  if (props.app.id === builtinId) return null;
  return <div className="launchControls">
    {link && <IconButton label={t("WqhZss")} icon={LinkIcon} onClick={() => copyText(link, t("L/PwZf"))} />}
    {!!items.length && <Popout align="right" position="bottom" renderPopout={({ closePopout }) => <ContextMenu inline items={items} aria-label={t("AXIHpV")} onClose={closePopout} />}>
      <IconButton label={t("UKOtz+")} icon={MoreHorizontalIcon} />
    </Popout>}
  </div>;
}

const STICKY = 66, BANNER = 106;

function useBannerColors(app: Pick<DirectoryApplication, "id" | "icon">) {
  const [color] = useAvatarPalette(app.icon ? applicationIconURL(app.id, app.icon, 80) : undefined);
  const light = useSyncExternalStore(subscribeAppearance, getEffectiveTheme) === "light";
  const banner = app.icon ? rgbHex(color) : "var(--background-base-low)";
  const settled = app.icon ? rgbHex(readableColor(color, light ? 0 : 0xffffff, 5, 0.6)) : banner;
  return { banner, settled, brightness: light ? 1.4 : 0.6 };
}

export function LauncherHeader({ app, scroller, back, children }: {
  app: Pick<DirectoryApplication, "id" | "icon" | "name">; scroller: RefObject<HTMLDivElement | null>; back(): void; children?: ReactNode;
}) {
  const sticky = useRef<HTMLDivElement>(null);
  const { banner, settled, brightness } = useBannerColors(app);
  const update = useCallback(() => {
    const node = scroller.current, start = BANNER - STICKY;
    if (!node) return;
    const end = Math.max(start + 1, Math.min(BANNER + 20, node.scrollHeight - node.clientHeight));
    sticky.current?.style.setProperty("--launch-settle", String(Math.max(0, Math.min(1, (node.scrollTop - start) / (end - start)))));
  }, [scroller]);
  useLayoutEffect(() => {
    const node = scroller.current;
    update();
    node?.addEventListener("scroll", update, { passive: true });
    return () => node?.removeEventListener("scroll", update);
  }, [scroller, update]);
  return <>
    <div ref={sticky} className="launchSticky" style={{ "--launch-banner": banner, "--launch-settled": settled, "--launch-brightness": brightness } as CSSProperties}>
      <div className="launchStickyBanner" />
      <BackButton back={back} />
      <div className="launchStickyName"><Heading variant="heading-lg/semibold">{app.name}</Heading></div>
    </div>
    {children}
    <div className="launchBanner" style={{ backgroundColor: banner }} />
  </>;
}
