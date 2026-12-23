import { useEffect, useId, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { Button, Field, Heading, Spinner, Switch, Text, Tooltip, useFieldIds, useRestoreFocus } from "@/components/common";
import { canonicalGameId, canOpenGameProfile } from "@/discord/games";
import { showToast } from "@/extensions/registry";
import { ChevronSmallRightIcon, EmbedIcon, EyeIcon, GameControllerIcon, XSmallIcon } from "@/icons";
import { t } from "@/i18n";
import { getRoute, navigate } from "@/router";
import { useGameRecord } from "@/stores/actions/statusGames";
import { getApplication, loadApplication, useApplications } from "@/stores/applications";
import { readJSON, writeJSON } from "@/stores/core";
import { authorizeSDKTestMode, closeSDKTools, currentSDKApplication, useSDKAccess, useSDKTools } from "@/stores/sdkTools";
import { resetApplicationTestMode, useApplicationTestMode } from "@/stores/testMode";
import { useCurrentUser } from "@/stores/user";
import { snowflake } from "@/utils/snowflake";
import { gameShopTarget } from "@/views/gameProfile/commerce/gameShopTarget";
import { useCommerceStore, useGameStorefront } from "@/views/gameProfile/commerce/store";
import { openGameProfile } from "@/views/gameProfile/open";
import { AccountLinking } from "./AccountLinking";
import { DraftPreview } from "./DraftPreview";
import { EmbedBuilder } from "./EmbedBuilder";
import "./sdkTools.css";

const widthKey = "social_layer_dev_tools_panel_width";
const bounded = (width: number) => Math.min(720, Math.max(320, width));
function initialWidth() {
  const saved = readJSON<unknown>(widthKey, null);
  return typeof saved === "number" && Number.isFinite(saved) && saved > 0 ? bounded(saved) : 350;
}

function ResizeHandle({ width, resize }: { width: number; resize: (width: number) => void }) {
  const drag = useRef<{ x: number; width: number; scale: number } | null>(null);
  function update(event: PointerEvent<HTMLDivElement>, end: boolean) {
    const start = drag.current;
    if (!start || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const next = bounded(Math.round(start.width + (start.x - event.clientX) / start.scale));
    resize(next);
    if (end) { drag.current = null; writeJSON(widthKey, next); }
  }
  return <div className="sdkResizeHandle wc-focus-ring" role="separator" aria-label={t("9Isknj")} tabIndex={0}
    aria-orientation="vertical" aria-valuemin={320} aria-valuemax={720} aria-valuenow={width}
    onPointerDown={(event) => {
      if (event.button !== 0 || !event.isPrimary) return;
      const target = event.currentTarget;
      target.setPointerCapture(event.pointerId);
      drag.current = { x: event.clientX, width, scale: target.getBoundingClientRect().width / target.offsetWidth };
    }} onPointerMove={(event) => update(event, false)} onPointerUp={(event) => update(event, true)}
    onLostPointerCapture={() => { drag.current = null; }} onKeyDown={(event) => {
      const next = event.key === "Home" ? 320 : event.key === "End" ? 720 :
        event.key === "ArrowLeft" ? bounded(width + 10) : event.key === "ArrowRight" ? bounded(width - 10) : null;
      if (next === null) return;
      event.preventDefault(); resize(next); writeJSON(widthKey, next);
    }} />;
}

function AutoProfile({ gameId }: { gameId: string }) {
  const game = useGameRecord(gameId);
  const user = useCurrentUser();
  const opened = useRef(false);
  useEffect(() => {
    if (!user || !game || opened.current || !canOpenGameProfile(game, user.nsfw_allowed)) return;
    opened.current = true;
    openGameProfile(game.id, { game });
  }, [game, user]);
  return null;
}

const tools = [
  { id: "embed", icon: EmbedIcon, title: "Z3uXLR", description: "sS4xGd" },
  { id: "draft", icon: EyeIcon, title: "QaMS5w", description: "8cYGJR" },
  { id: "link", icon: GameControllerIcon, title: "vR0zs6", description: "136Fdw" },
] as const;
type Tool = typeof tools[number];

function ToolRow({ tool, focus, onOpen }: { tool: Tool; focus: boolean; onOpen: () => void }) {
  const id = useId();
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (focus) ref.current?.focus({ preventScroll: true }); }, [focus]);
  return <li><button ref={ref} className="sdkToolRow wc-focus-ring" onClick={onOpen} aria-labelledby={id} aria-describedby={`${id}-description`}>
    <tool.icon size="sm" className="sdkToolIcon" />
    <span className="sdkToolText">
      <Text tag="span" id={id} variant="body-sm/semibold" color="text-strong">{t(tool.title)}</Text>
      <Text tag="span" id={`${id}-description`} variant="body-xs/medium" color="text-subtle">{t(tool.description)}</Text>
    </span>
    <ChevronSmallRightIcon size="sm" className="sdkToolChevron" />
  </button></li>;
}

function ToolMenu({ applicationId, canTest }: { applicationId: string; canTest: boolean }) {
  const [detail, setDetail] = useState<Tool["id"]>();
  const last = useRef<Tool["id"]>(undefined);
  const ids = useFieldIds();
  const { testMode } = useGameStorefront(applicationId);
  const state = useCommerceStore.getState();
  const hasShop = !!state.storefronts.get(applicationId)?.value || !!state.storefrontEntries.get(applicationId)?.value?.length;
  const pending = useApplicationTestMode((s) => s.authorizing.size > 0);
  const panel = useSDKTools((s) => s.panel);
  async function setEnabled(enabled: boolean) {
    if (!currentSDKApplication(applicationId) || pending) return;
    if (!enabled) return resetApplicationTestMode();
    const authorized = await authorizeSDKTestMode(applicationId);
    if (!authorized && useSDKTools.getState().panel === panel) showToast(useApplicationTestMode.getState().error ?? t("SDP0vo"), { kind: "error" });
  }
  function open(id: Tool["id"]) {
    if (id === "embed") {
      const route = getRoute();
      if (route.name !== "shop" || gameShopTarget(route.search)?.applicationId !== applicationId) {
        navigate(`/shop?tab=game-shops&applicationId=${applicationId}`);
      }
    }
    last.current = id;
    setDetail(id);
  }
  const back = () => setDetail(undefined);
  if (detail === "link") return <AccountLinking applicationId={applicationId} onBack={back} />;
  if (detail === "embed" && hasShop) return <EmbedBuilder applicationId={applicationId} onBack={back} />;
  if (detail === "draft" && canTest) return <DraftPreview applicationId={applicationId} enabled={testMode} pending={pending} onEnable={() => void setEnabled(true)} onBack={back} />;
  return <div className="sdkToolsHome scroller-base scroller-thin">
    <ul className="sdkToolsList">{tools.map((tool) => (tool.id === "link" || hasShop && (tool.id === "embed" || canTest)) &&
      <ToolRow key={tool.id} tool={tool} focus={last.current === tool.id} onOpen={() => open(tool.id)} />)}</ul>
    {canTest && <Field className="sdkToolsToggle" layout="horizontal" ids={ids} label={t("5+pp1j")} description={t("UEBUZF")} disabled={pending}>
      <Switch id={ids.controlId} aria-labelledby={ids.labelId} aria-describedby={ids.descriptionId} checked={testMode} disabled={pending} onChange={(enabled) => void setEnabled(enabled)} />
    </Field>}
  </div>;
}

type Panel = NonNullable<ReturnType<typeof useSDKTools.getState>["panel"]>;
function Sidebar({ panel }: { panel: Panel }) {
  const { applicationId, guildId, openGameProfile } = panel;
  const access = useSDKAccess(applicationId, guildId, true);
  const app = useApplications(() => getApplication(applicationId));
  const active = useApplicationTestMode((s) => s.applicationId === applicationId ? s.application : undefined);
  const application = active ?? app;
  const [width, setWidth] = useState(initialWidth);
  const [failed, setFailed] = useState(false);
  const ref = useRef<HTMLElement>(null);
  useRestoreFocus();
  useLayoutEffect(() => {
    const style = document.body.style;
    style.setProperty("--devtools-sidebar-width", `${width}px`);
    return () => { style.removeProperty("--devtools-sidebar-width"); };
  }, [width]);
  useEffect(() => {
    if (!access.visible) { if (useSDKTools.getState().panel === panel) closeSDKTools(); return; }
    if (app || failed) return;
    let current = true;
    void loadApplication(applicationId).catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [access.visible, app, applicationId, failed, panel]);
  useEffect(() => { ref.current?.focus({ preventScroll: true }); }, [panel]);
  if (!access.visible) return null;
  const gameId = openGameProfile && application ? canonicalGameId(application) ?? (app && canonicalGameId(app)) : undefined;
  return <aside ref={ref} tabIndex={-1} data-app-right-panel className="sdkToolsPanel" aria-label={t("9Isknj")} style={{ width }}>
    <ResizeHandle width={width} resize={setWidth} />
    <header className="sdkToolsHeader">
      <Heading variant="heading-sm/semibold" lineClamp={1}>{t("KoK4J9", { appName: application?.name ?? "" })}</Heading>
      <Tooltip text={t("cpT0Cq")}><Button variant="icon-only" size="small" icon={XSmallIcon} aria-label={t("cpT0Cq")} onClick={closeSDKTools} /></Tooltip>
    </header>
    <div className="sdkToolsBody">
      {application ? <ToolMenu applicationId={applicationId} canTest={access.test} /> : <div className="sdkToolsLoading">{failed ? <><Text role="alert">{t("F8FvUy")}</Text><Button variant="secondary" onClick={() => setFailed(false)}>{t("w3ND8L")}</Button></> : <Spinner />}</div>}
    </div>
    {snowflake(gameId) && <AutoProfile gameId={gameId} />}
  </aside>;
}

export function SDKTools() {
  const panel = useSDKTools((s) => s.panel);
  return panel && <Sidebar key={panel.applicationId} panel={panel} />;
}
