import { useId, useRef, type KeyboardEvent, type RefObject } from "react";
import { AnchoredLayer, Heading, KeyCombo, NewBadge, Text, Tooltip, cx, useClickOutside, useEscapeLayer } from "@/components/common";
import { t } from "@/i18n";
import { PlusLargeIcon, XSmallIcon } from "@/icons";
import { startTab, useChannelTabs } from "@/router/channelTabs";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent } from "@/stores/discovery";
import { useDiscoveryVisibility } from "@/views/discovery";
import { settingError } from "@/views/settings/prefs";
import { ChannelTabItem } from "./ChannelTabItem";
import { NewTabPicker } from "./NewTabPicker";
import { useTabLayout } from "./useTabLayout";
import "./channelTabBar.css";

const coachmark = DiscoveryContent.CHANNEL_TABS_UPSELL_POPOVER;

function dismissCoachmark() {
  void dismissDiscoveryContent(coachmark).catch(settingError);
}

function TabCoachmark({ target }: { target: RefObject<HTMLButtonElement | null> }) {
  const layer = useRef<HTMLDivElement>(null);
  const description = useId();
  useEscapeLayer(dismissCoachmark);
  useClickOutside([target, layer], dismissCoachmark);
  return <AnchoredLayer target={target} layerRef={layer} position="bottom" spacing={14}>
    {({ position, nudge }) => <div className="discoveryCoachmark ct_coachmark">
      <button type="button" className="ct_discover wc-focus-ring" aria-label={t("GR7NIF")} aria-describedby={description}
        onClick={() => { dismissCoachmark(); startTab(); }}>
        <NewBadge />
        <Heading level={3} variant="heading-sm/semibold">{t("lJzCAB")}</Heading>
        <Text id={description} variant="body-sm/normal" color="text-subtle">{t("wSX6N3")}</Text>
      </button>
      <button type="button" className="discoveryCoachmarkClose" aria-label={t("cpT0Cq")} onClick={dismissCoachmark}><XSmallIcon size="sm" /></button>
      <span className="ct_caret" data-position={position} style={{ left: `calc(50% - ${nudge}px)` }} aria-hidden />
    </div>}
  </AnchoredLayer>;
}

function NewTabButton() {
  const newTabButtonRef = useRef<HTMLButtonElement>(null);
  const picker = useChannelTabs((s) => s.picker);
  const popout = useChannelTabs((s) => s.treatment === 1);
  const limit = useChannelTabs((s) => s.limit);
  const full = useChannelTabs((s) => s.tabs.length >= s.limit);
  const visible = useDiscoveryVisibility(!picker && !full);
  const showCoachmark = useDiscoveryContent(coachmark, visible);
  const label = full ? t("I8l3Z+", { count: limit }) : t("GR7NIF");
  return <div className="ct_new" onDoubleClick={(e) => e.stopPropagation()}>
    <Tooltip position="bottom" shouldShow={!showCoachmark && !picker} labelChild={false}
      text={full ? label : <span className="ttl_navigationTooltip">{label}<KeyCombo shortcut="mod+t" /></span>}>
      <button ref={newTabButtonRef} type="button" className={cx("tbtn_clickable wc-focus-ring", picker && "tbtn_selected", full && "tbtn_disabled")}
        aria-label={label} aria-haspopup={popout ? "dialog" : undefined} aria-expanded={popout ? picker : undefined} aria-disabled={full}
        onClick={() => {
          if (full) return;
          if (showCoachmark) dismissCoachmark();
          startTab();
        }}><PlusLargeIcon size="xs" color="currentColor" /></button>
    </Tooltip>
    {picker && <NewTabPicker target={newTabButtonRef} />}
    {showCoachmark && <TabCoachmark target={newTabButtonRef} />}
  </div>;
}

function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
  const { currentTarget, target, key } = event;
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
    event.nativeEvent.isComposing || !(target instanceof HTMLElement) || !currentTarget.contains(target)) return;
  if (key !== "ArrowRight" && key !== "ArrowLeft" && key !== "Home" && key !== "End") return;
  const buttons = currentTarget.querySelectorAll<HTMLButtonElement>(".ct_tab:not([inert]) .ct_button, .ct_new > button");
  const origin = target.closest(".ct_tab")?.querySelector(".ct_button") ?? target;
  const index = Array.prototype.indexOf.call(buttons, origin);
  if (index < 0) return;
  event.preventDefault();
  event.stopPropagation();
  const step = (key === "ArrowRight") === (getComputedStyle(currentTarget).direction === "ltr") ? 1 : -1;
  const next = key === "Home" ? 0 : key === "End" ? buttons.length - 1 : (index + step + buttons.length) % buttons.length;
  buttons[next].focus();
}

export function ChannelTabBar() {
  const tabs = useChannelTabs((s) => s.tabs);
  const activeId = useChannelTabs((s) => s.activeId);
  const { strip, list, slots, beginDrag, dragging, onFocus, onBlur } = useTabLayout(tabs, activeId);
  return <div ref={strip} className="ct_strip" role="group" aria-label={t("es0PkU")} onFocus={onFocus} onBlur={onBlur} onKeyDown={moveFocus}>
    <div className="ct_items" ref={list}>
      {slots.map(({ tab, animation }) => <ChannelTabItem key={tab.id} tab={tab} animation={animation}
        active={activeId === tab.id} only={tabs.length === 1} dragging={dragging} beginDrag={beginDrag} />)}
    </div>
    <NewTabButton />
  </div>;
}
