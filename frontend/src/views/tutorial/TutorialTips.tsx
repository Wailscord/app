import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Button } from "@/components/common";
import { DiscoveryCoachmark } from "@/components/common/DiscoveryCoachmark";
import { ChannelType } from "@/discord/types";
import { t, tx } from "@/i18n";
import { GroupPlusIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { useRoute } from "@/router";
import { getGuildChannels, useGuild, useGuilds } from "@/stores";
import { confirmTutorialTip, passTutorialTip, skipTutorial, tutorialTips, tutorialTipShown, useTutorial, type TutorialTip } from "@/stores/tutorial";
import { assetURL } from "@/utils/cdn";
import "./tutorial.css";

type Side = "top" | "right" | "bottom" | "left";
interface Place { target: string; side: Side; popout?: Side; x?: number; important?: boolean }

const places: Record<TutorialTip, Place> = {
  "voice-conversations": { target: "[data-voice-row=true]", side: "right", x: -20, important: true },
  "writing-messages": { target: "[data-composer-channel]", side: "left", popout: "top", x: 75, important: true },
  "direct-messages": { target: ".pc_searchBarComponent", side: "right", x: -52 },
  "create-first-server": { target: "#guildsnav___create-join-button", side: "right", x: -12, important: true },
  "organize-by-topic": { target: "[data-channel-row]", side: "right", x: -44 },
  "instant-invite": { target: "[data-channel-row]", side: "right", x: -60, important: true },
  "whos-online": { target: ".ml-membersGroup", side: "left", x: 24 },
  "server-settings": { target: ".gh_guildDropdown", side: "right", popout: "bottom", x: -52 },
  "friends-list": { target: "#guildsnav___home", side: "right", x: -12 },
  "create-more-servers": { target: "#guildsnav___create-join-button", side: "right", x: -12 },
};
const cdn = "https://cdn.discordapp.com/assets/content/";
const graphics: Partial<Record<TutorialTip, string>> = {
  "voice-conversations": "2fbf80a634ec810152549bc64cc498329014001bf81341a6fd08ca73f0370316.svg",
  "writing-messages": "bdb4aa801d39492170cf3db05e482b46af127a4a87ba006b661eb376daeaee04.svg",
  "organize-by-topic": "5d2fe3296aafdf78f5a3c44a803c714f1c90e3b0d6d1c7290aa5fdf2e79831e3.svg",
};
const size = 36;
const art = {
  "--tutorial-outer": `url("${assetURL("fd5f7ebed980d3e1.svg")}")`, "--tutorial-inner": `url("${assetURL("dabf5fea0bb87bf8.svg")}")`,
  "--tutorial-mark": `url("${assetURL("c200a7504d42173d.svg")}")`, "--tutorial-dot": `url("${assetURL("5c37dde2c8764c10.svg")}")`,
} as CSSProperties;

function copy(tip: TutorialTip, serverName: string) {
  switch (tip) {
    case "voice-conversations": return [t("w5HAll"), t("Ww4hhq")];
    case "writing-messages": return [t("nkP0ly"), tx("oQuG3K", { serverName })];
    case "organize-by-topic": return [t("j/5+IX"), t("mufH2P")];
    case "whos-online": return [t("l2nSoI"), tx("y6tbBB")];
    case "instant-invite": return [t("XcehY3"), tx("ymkBti", { shareIcon: t("VINpSK"), shareIconHook: (_children, key) => <GroupPlusIcon key={key} size="xs" /> })];
    case "server-settings": return [t("wc8wi5"), tx("mIfDhc")];
    case "direct-messages": return [t("V07x5y"), tx("GEBBey")];
    case "create-more-servers": return [t("50FORo"), tx("zVL4qa")];
    case "create-first-server": return [t("CtOX9T"), tx("TflqTe")];
    case "friends-list": return [t("Fnk9L4"), tx("NTq0AZ")];
  }
}

function position({ target, side, x = 0 }: Place) {
  const element = document.querySelector<HTMLElement>(target);
  if (!element?.checkVisibility()) return;
  const box = element.getBoundingClientRect();
  if (!box.width || element.closest("[inert]")) return;
  const middle = box.top + (box.height - size) / 2;
  const left = side === "left" ? box.left - size : side === "right" ? box.right : box.left + (box.width - size) / 2;
  return { left: left + x, top: side === "top" ? box.top - size : side === "bottom" ? box.bottom : middle };
}

function usePosition(place: Place) {
  const [point, setPoint] = useState<{ left: number; top: number }>();
  useEffect(() => {
    const update = () => setPoint((old) => {
      const next = position(place);
      return next && old && next.left === old.left && next.top === old.top ? old : next;
    });
    update();
    const timer = setInterval(update, 500);
    window.addEventListener("resize", update);
    return () => { clearInterval(timer); window.removeEventListener("resize", update); };
  }, [place]);
  return point;
}

function Tip({ tip, serverName }: { tip: TutorialTip; serverName: string }) {
  const place = places[tip], point = usePosition(place), graphic = graphics[tip];
  const [open, setOpen] = useState(false);
  const marker = useRef<HTMLButtonElement>(null);
  if (!point) return null;
  const [title, body] = copy(tip, serverName);
  const confirm = () => void confirmTutorialTip(tip).catch(() => undefined);
  return <div className="tutorialTip" style={{ ...art, ...point }}>
    <button ref={marker} type="button" className={place.important ? "tutorialMarker important" : "tutorialMarker"} aria-label={t("IyCzIF")} aria-haspopup="dialog" aria-expanded={open}
      onClick={() => setOpen(!open)}><span className="tutorialOuter" /><span className="tutorialInner" />
      {place.important && <><span className="tutorialMark" /><span className="tutorialDot" /></>}</button>
    <DiscoveryCoachmark target={marker} shown={open} position={place.popout ?? place.side} title={title} body={body} onClose={() => setOpen(false)}
      graphic={graphic && <img alt="" src={proxied(cdn + graphic)} />} actions={<>
        <Button fullWidth onClick={confirm}>{t("+IrDzN")}</Button>
        {!graphic && <Button fullWidth variant="secondary" onClick={() => void skipTutorial().catch(() => undefined)}>{t("33wtxt")}</Button>}
      </>} />
  </div>;
}

export function TutorialTips() {
  const suppressed = useTutorial((state) => state.suppressed);
  return suppressed ? null : <ActiveTips />;
}

function ActiveTips() {
  useTutorial();
  const route = useRoute();
  const guildId = route.name === "channel" ? route.guildId : null;
  const guild = useGuild(guildId), guilds = useGuilds();
  const voice = guildId != null && getGuildChannels(guildId).some(({ type }) => type === ChannelType.GUILD_VOICE);
  useEffect(() => {
    if (guildId && !voice && tutorialTipShown("voice-conversations")) passTutorialTip("voice-conversations");
  }, [guildId, voice]);
  const shown = (Object.keys(tutorialTips) as TutorialTip[]).filter((tip) => tutorialTipShown(tip) &&
    (tip !== "create-first-server" || !guilds.length) && (tip !== "create-more-servers" || guilds.length > 0) && (tip !== "writing-messages" || guild != null));
  return <>{shown.map((tip) => <Tip key={tip} tip={tip} serverName={guild?.name ?? ""} />)}</>;
}
