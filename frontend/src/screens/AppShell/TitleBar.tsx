import { useLayoutEffect } from "react";
import { Tooltip, cx } from "@/components/common";
import { ArrowLargeLeftIcon, ArrowLargeRightIcon, BellIcon, CircleQuestionIcon, ClydeIcon, CompassIcon, FriendsIcon, GroupIcon, InventoryIcon, MagicWandIcon, MagnifyingGlassIcon, NitroWheelIcon, QuestsIcon, ShopIcon, StarIcon } from "@/icons";
import { ProjectEntry } from "@/views/conjure/ProjectEntry";
import { t, useLocale } from "@/i18n";
import { isMac } from "@/keybinds";
import { usePhone } from "@/platform/phone";
import { useChannelTabs } from "@/router/channelTabs";
import { goInHistory, isFavoritesRoute, routeGuildId, useHistoryNavigation, useRoute } from "@/router";
import { notificationPlacement } from "@/router/notifications";
import { usePanes } from "@/router/panes";
import { useExperimentStore } from "@/stores/experiments";
import { useGuild } from "@/stores";
import { useScreeningStore } from "@/stores/actions/memberScreening";
import { guildIconURL } from "@/utils";
import { FriendsTools } from "@/views/friends/dock/FriendsEntry";
import { InboxButton } from "@/views/inbox";
import { NotificationEntry } from "@/views/inbox/center/NotificationEntry";
import { guildAcronym } from "@/views/guilds";
import { ChannelTabBar } from "./ChannelTabBar";
import { goBack } from "./back";
import { openQuickSwitcher } from "./QuickSwitcher";

function LocationTitle() {
  const route = useRoute();
  const joined = useGuild(routeGuildId(route));
  const pending = useScreeningStore((s) => route.name === "member-verification" ? s.guilds.get(route.guildId) : undefined);
  const guild = joined ?? pending;
  if (route.name === "channel" && route.inbox && !route.channelId) return <div className="ttl_title"><BellIcon size="sm" /><span>{t("HcoRu0")}</span></div>;
  if (isFavoritesRoute(route)) return <div className="ttl_title"><StarIcon size="sm" /><span>{t("wMWyci")}</span></div>;
  if (!guild && route.name === "member-verification") return <div className="ttl_title">{t("scsU+l")}</div>;
  if (route.name === "library") return <div className="ttl_title"><InventoryIcon size="sm" /><span>{t("cw57ar")}</span></div>;
  if (route.name === "conjure" && !guild) return <div className="ttl_title"><MagicWandIcon size="sm" /><span>{t("uk6jhJ")}</span></div>;
  if (guild != null) return <div className="ttl_title">{guild.icon != null ? <img className="ttl_guildIcon" width={16} height={16} src={guildIconURL(guild, 32)} alt=" " /> : <span className="ttl_guildIcon ttl_acronym" aria-hidden>{guildAcronym(guild.name)}</span>}<span>{guild.name}</span></div>;
  const icon = route.name === "family-center" ? <GroupIcon size="sm" /> : route.name === "quest-home" ? <QuestsIcon size="sm" /> : route.name === "guild-discovery" ? <CompassIcon size="sm" /> : route.name === "store" ? <NitroWheelIcon size="sm" /> : route.name === "shop" ? <ShopIcon size="sm" /> : route.name === "channel" && route.channelId != null ? <ClydeIcon size="sm" /> : <FriendsIcon size="sm" />;
  const label = route.name === "family-center" ? t("RZqaJn") : route.name === "quest-home" ? t("JALI2K") : route.name === "guild-discovery" ? t("4nEZLk") : route.name === "store" ? t("Ipxkog") : route.name === "shop" ? t("pWG4ze") : route.name === "message-requests" ? t("e7GWjQ") : route.name === "channel" && route.channelId != null ? t("YUU0RF") : t("TdEu5X");
  return <div className="ttl_title">{icon}<span>{label}</span></div>;
}

function PhoneTitleBar() {
  const page = usePanes((s) => s.pane === "page");
  const placement = useExperimentStore(notificationPlacement);
  return <div className={cx("tbar_bar", !page && "tbar_aboveRail")} data-window-chrome="true">
    <div className="tbar_title"><LocationTitle /></div>
    <div className="tbar_leading">{page
      ? <button className="bfw_button" aria-label={t("B9vzIP")} onClick={goBack}><ArrowLargeLeftIcon size="sm" /></button>
      : <button className="bfw_button" aria-label={t("LzcpeZ")} onClick={openQuickSwitcher}><MagnifyingGlassIcon size="sm" /></button>}</div>
    <div className="tbar_trailing">{placement === "title" ? <NotificationEntry placement={placement} /> : !placement && <InboxButton />}</div>
  </div>;
}

export function TitleBar() {
  return usePhone() ? <PhoneTitleBar /> : <WindowTitleBar />;
}

function WindowTitleBar() {
  const { canGoBack, canGoForward } = useHistoryNavigation();
  const placement = useExperimentStore(notificationPlacement);
  const showTabs = useChannelTabs((s) => s.treatment !== 0 && s.tabs.length > 0);
  useLocale();
  useLayoutEffect(() => {
    if (!showTabs) return;
    const root = document.documentElement;
    root.classList.add("refresh-title-bar-large");
    return () => root.classList.remove("refresh-title-bar-large");
  }, [showTabs]);

  return <div className={cx("tbar_bar", showTabs && "tbar_desktop", showTabs && isMac && document.dir === "rtl" && "tbar_macRtl")} data-window-chrome="true">
    <div className="tbar_title">{!showTabs && <LocationTitle />}</div>
    <div className={cx("tbar_leading", showTabs && "tbar_leadingGrow")}>
      <div className="bfw_backForwardButtons">
        <div className="bfw_arrows">
          <Tooltip text={t("B9vzIP")} position="bottom"><button className="bfw_button" aria-label={t("B9vzIP")} disabled={!canGoBack} onClick={() => goInHistory(-1)}><ArrowLargeLeftIcon size="xs" /></button></Tooltip>
          <Tooltip text={t("9KJ29e")} position="bottom"><button className="bfw_button" aria-label={t("9KJ29e")} disabled={!canGoForward} onClick={() => goInHistory(1)}><ArrowLargeRightIcon size="xs" /></button></Tooltip>
        </div>
        <Tooltip text={t("LzcpeZ")} position="bottom"><button className="bfw_button" aria-label={t("LzcpeZ")} onClick={openQuickSwitcher}><MagnifyingGlassIcon size="xs" /></button></Tooltip>
      </div>
      {showTabs && <ChannelTabBar />}
      {placement === "title" && <NotificationEntry placement={placement} />}
    </div>
    <div className="tbar_trailing">
      <FriendsTools />
      <ProjectEntry />
      {!placement && <InboxButton />}
      <Tooltip text={t("cqEoj/")} position="bottom"><a className="tbtn_clickable" href="https://support.discord.com" target="_blank" rel="noreferrer" aria-label={t("cqEoj/")}><CircleQuestionIcon size="sm" /></a></Tooltip>
    </div>
  </div>;
}
