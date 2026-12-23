import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Button, DiscoveryCoachmark } from "@/components/common";
import { t } from "@/i18n";
import { proxied } from "@/platform/native";
import { navigate } from "@/router";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent, useGamesDiscoveryEnabled } from "@/stores/discovery";
import { useDiscoveryVisibility } from "@/views/discovery";
import { settingError } from "@/views/settings/prefs";

const coachmark = DiscoveryContent.GLOBAL_DISCOVERY_GAMES_TAB_COACHMARK;
const illustration = "https://cdn.discordapp.com/assets/content/7cac91fa7947d949e265315fad6d550d743b3e422de7c61a36bdf58228e55903.svg";

export function dismissGamesCoachmark() {
  void dismissDiscoveryContent(coachmark).catch(settingError);
}

export function useGamesCoachmark() {
  const available = useDiscoveryVisibility(useGamesDiscoveryEnabled());
  return useDiscoveryContent(coachmark, available);
}

type RailRef = RefObject<HTMLDivElement | null>;
export function GamesDiscoveryCoachmark({ button, scroller }: { button: RailRef; scroller: RailRef }) {
  const bottom = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState<boolean>();
  useLayoutEffect(() => {
    const node = button.current;
    if (!node) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.intersectionRatio >= 0.5), { root: scroller.current, threshold: 0.5 });
    observer.observe(node);
    return () => observer.disconnect();
  }, [button, scroller]);
  function discover() {
    navigate("/discovery/games");
    dismissGamesCoachmark();
  }
  return <>
    <div className="gamesCoachmark-anchor" ref={bottom} aria-hidden />
    <DiscoveryCoachmark shown={visible != null} target={visible ? button : bottom} align="end" onClose={dismissGamesCoachmark}
      graphic={<img src={proxied(illustration)} alt="" />} title={t("fr7A8J")} body={t("d52k7Y")}
      actions={<Button variant="brand" onClick={discover}>{t("RzWDqY")}</Button>} />
  </>;
}
