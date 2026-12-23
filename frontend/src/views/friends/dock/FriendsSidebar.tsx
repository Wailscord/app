import { useLayoutEffect, useMemo, useRef, useState, type ComponentType, type CSSProperties, type MouseEvent, type ReactElement, type RefObject } from "react";
import { AnchoredLayer, Button, ContextMenu, MenuCheckboxItem, MenuGroup, MenuRadioItem, Popout, type PopoutProps, SearchBar, Text, Tooltip,
  cx, useClickOutside, useEscapeLayer, useRestoreFocus } from "@/components/common";
import { useModalOpen } from "@/components/common/Modal";
import { t } from "@/i18n";
import { ChevronSmallDownIcon, FiltersHorizontalIcon, FriendsIcon, MagnifyingGlassIcon, PanelClosedIcon, PanelOpenIcon, UserPlusIcon, type IconProps } from "@/icons";
import { readJSON, writeJSON } from "@/stores/core";
import { useSidebarData, useSidebarOwner, type SidebarOwner, type SidebarRequest } from "./sidebarData";
import { resizeKey, sidebarWidth, type SidebarFriend, type SidebarOptions } from "./sidebarModel";
import { SearchResults, SidebarList } from "./SidebarList";
import { IncomingRequests, SidebarAddFriend } from "./SidebarRequests";
import "./friendsSidebar.css";

interface PanelProps {
  collapsed: boolean;
  appBar: boolean;
  onCollapse(collapsed: boolean): void;
}

interface HeaderProps extends PanelProps {
  owner: SidebarOwner;
  outgoing: SidebarRequest[];
  friends: SidebarFriend[];
  options: SidebarOptions;
  save(options: SidebarOptions): void;
  width: number;
}

function Options({ options, save, width, close }: Pick<HeaderProps, "options" | "save" | "width"> & { close(): void }) {
  const { groupingMode, voiceGroupingEnabled } = options;
  const modes = [["/lMTzd", "IzzWNM"], ["aKZ12v", "lE79Lm"], ["eVxFX3", null]] as const;
  return <div className="fsb-options" style={{ width }}>
    <ContextMenu inline aria-label={t("i+986w")} onClose={close} className="fsb-menu">
      <MenuGroup label={t("OvTyCX")}>
        {([0, 1, 2] as const).map(mode => {
          const [title, description] = modes[mode];
          return <MenuRadioItem key={mode} id={`friends-list-grouping-mode-${mode}`} label={t(title)} subtext={description && t(description)}
            checked={groupingMode === mode} action={() => { save({ ...options, groupingMode: mode }); close(); }} />;
        })}
      </MenuGroup>
      {groupingMode !== 2 && <MenuGroup label={t("8/udY0")}>
        <MenuCheckboxItem id="friends-list-group-voice-channels" label={t("/b1eZT")} subtext={t("/bZ+Av")} checked={voiceGroupingEnabled}
          action={() => { save({ ...options, voiceGroupingEnabled: !voiceGroupingEnabled }); close(); }} />
      </MenuGroup>}
    </ContextMenu>
  </div>;
}

function SidebarSearch({ owner, friends, width, collapsed, close }: Pick<HeaderProps, "owner" | "friends" | "width" | "collapsed"> & { close(): void }) {
  const [query, setQuery] = useState("");
  const input = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const refs = useMemo(() => [input, panel], []);
  useRestoreFocus();
  useEscapeLayer(close, !collapsed);
  useClickOutside(refs, close, !collapsed);
  function down(event: React.KeyboardEvent) {
    if (event.key !== "ArrowDown" || event.nativeEvent.isComposing || !(event.target instanceof HTMLInputElement)) return;
    const first = panel.current?.querySelector<HTMLButtonElement>(".fsb-personMain:enabled");
    if (first) { event.preventDefault(); first.focus(); }
  }
  const search = <div ref={input} className="fsb-searchBox" onKeyDown={down}>
    <SearchBar query={query} onChange={setQuery} onClear={() => setQuery("")} aria-label={t(collapsed ? "lLDtTK" : "60M8Ae")}
      placeholder={t("lLDtTK")} autoFocus size={collapsed ? "md" : "sm"} />
  </div>;
  const results = <div className="fsb-searchPanel" style={{ width }} ref={panel}>
    {collapsed && search}<SearchResults owner={owner} friends={friends} query={query} close={close} />
  </div>;
  return collapsed ? results : <>{search}<AnchoredLayer target={input} position="bottom" nudgeIntoViewport={false} spacing={8} clampHeight>{() => results}</AnchoredLayer></>;
}

function AddButton({ owner, outgoing, collapsed, children }: Pick<HeaderProps, "owner" | "outgoing" | "collapsed"> & { children?: PopoutProps["children"] }) {
  const button = <Popout position={collapsed ? "left" : "bottom"} ignoreModalClicks
    renderPopout={() => <SidebarAddFriend owner={owner} rows={outgoing} />}>
    {children ?? <button className="fsb-tool wc-focus-ring" aria-label={t("au4mU4")}><UserPlusIcon size="sm" color="currentColor" /></button>}
  </Popout>;
  return children ? button : <Tooltip text={t("au4mU4")} position={collapsed ? "left" : "top"}><div>{button}</div></Tooltip>;
}

function CompactControls({ props, target, close }: { props: HeaderProps; target: RefObject<HTMLButtonElement | null>; close(): void }) {
  const layer = useRef<HTMLDivElement>(null);
  const refs = useMemo(() => [target, layer], [target]);
  useRestoreFocus();
  const modalOpen = useModalOpen();
  useClickOutside(refs, close, !modalOpen);
  useEscapeLayer(close);
  useLayoutEffect(() => { layer.current?.querySelector("button")?.focus(); }, []);
  function tool(Icon: ComponentType<IconProps>, label: string, render: (dismiss: () => void) => ReactElement) {
    return <Tooltip text={label} position="left"><div><Popout position="left" renderPopout={({ closePopout }) => render(closePopout)}>
      <button className="fsb-tool wc-focus-ring" aria-label={label}><Icon size="sm" color="currentColor" /></button>
    </Popout></div></Tooltip>;
  }
  return <AnchoredLayer target={target} layerRef={layer} position="bottom" spacing={8}>{() => <div className="fsb-compactControls">
    {tool(FiltersHorizontalIcon, t("i+986w"), dismiss => <Options {...props} width={264} close={dismiss} />)}
    {tool(MagnifyingGlassIcon, t("60M8Ae"), () => <SidebarSearch {...props} width={264} close={close} />)}
    <AddButton {...props} />
  </div>}</AnchoredLayer>;
}

function SidebarHeader(props: HeaderProps) {
  const { collapsed, appBar, onCollapse, width } = props;
  const [controls, setControls] = useState(false);
  const [search, setSearch] = useState(false);
  const [compact, setCompact] = useState(false);
  const header = useRef<HTMLElement>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const tools = useRef<HTMLDivElement>(null);
  const expand = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const parent = header.current, label = ghost.current, buttons = tools.current;
    if (!parent || !label || !buttons) return;
    const measure = () => setCompact(parent.clientWidth - label.offsetWidth - buttons.offsetWidth <= 24);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(parent);
    observer.observe(label);
    observer.observe(buttons);
    return () => observer.disconnect();
  }, [collapsed, search]);
  const title = <Text tag="span" variant="heading-sm/medium">{t("7kJd9e")}</Text>;
  const caret = <ChevronSmallDownIcon size="sm" color="var(--text-default)" />;
  return <header className="fsb-header" ref={header}>
    {collapsed ? <>
      <Tooltip text={t("Dr/+ku")} position="left"><button className="fsb-tool wc-focus-ring" ref={expand} aria-label={t("Dr/+ku")}
        onClick={() => onCollapse(false)} onContextMenu={event => { event.preventDefault(); setControls(true); }}
        onKeyDown={event => { if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) { event.preventDefault(); setControls(true); } }}>
        <PanelClosedIcon size="sm" color="currentColor" />
      </button></Tooltip>
      {controls && <CompactControls target={expand} props={props} close={() => setControls(false)} />}
    </> : search ? <SidebarSearch {...props} width={width - 16} close={() => setSearch(false)} /> : <>
      <div className="fsb-mode fsb-ghost" ref={ghost} aria-hidden>{title}{caret}</div>
      <Tooltip text={t("wvbB3Z")}><div><Popout align="left" renderPopout={({ closePopout }) => <Options {...props} width={width - 16} close={closePopout} />}>
        <button className="fsb-mode wc-focus-ring" aria-label={t("7kJd9e")} aria-haspopup="menu">
          {compact ? <FriendsIcon size="xs" color="var(--icon-default)" /> : title}{caret}
        </button>
      </Popout></div></Tooltip>
      <div className="fsb-tools" ref={tools}>
        <Tooltip text={t("60M8Ae")}><button className="fsb-tool wc-focus-ring" aria-label={t("60M8Ae")} onClick={() => setSearch(true)}>
          <MagnifyingGlassIcon size="sm" color="currentColor" />
        </button></Tooltip>
        <AddButton {...props} />
        {!appBar && <Tooltip text={t("JZCSRZ")}><button className="fsb-tool wc-focus-ring" aria-label={t("JZCSRZ")} onClick={() => onCollapse(true)}>
          <PanelOpenIcon size="sm" color="currentColor" />
        </button></Tooltip>}
      </div>
    </>}
  </header>;
}

function SidebarEmpty(props: Pick<HeaderProps, "owner" | "outgoing" | "collapsed">) {
  return <div className="fsb-empty">
    <div className="fsb-emptyArt">
      {props.collapsed && <AddButton {...props}><Button size="small" variant="secondary" icon={UserPlusIcon} aria-label={t("au4mU4")} /></AddButton>}
      {Array.from({ length: 10 }, (_, index) => <div className="fsb-emptyRow" aria-hidden key={index}><i /><b /></div>)}
    </div>
    {!props.collapsed && <div className="fsb-emptyCopy">
      <FriendsIcon size="lg" color="var(--icon-default)" />
      <div><Text variant="heading-sm/medium">{t("4fvi9I")}</Text><Text variant="body-sm/normal" color="text-muted">{t("OZj923")}</Text></div>
      <AddButton {...props}><Button fullWidth icon={UserPlusIcon}>{t("au4mU4")}</Button></AddButton>
    </div>}
  </div>;
}

function SidebarPanel({ owner, collapsed, appBar, onCollapse }: PanelProps & { owner: SidebarOwner }) {
  const { friends, incoming, outgoing } = useSidebarData(owner);
  const storage = `FriendRowStore:${owner.account}`;
  const [options, setOptions] = useState<SidebarOptions>(() => {
    const saved = readJSON<Partial<SidebarOptions> | null>(storage, null);
    const mode = saved?.groupingMode;
    return { groupingMode: mode === 1 || mode === 2 ? mode : 0, voiceGroupingEnabled: saved?.voiceGroupingEnabled !== false };
  });
  function save(next: SidebarOptions) {
    if (!owner.current()) return;
    setOptions(next);
    writeJSON(storage, next);
  }
  const [width, setWidth] = useState(collapsed ? 64 : 280);
  const [resizing, setResizing] = useState(false);
  const [revision, dismiss] = useState(0);
  const drag = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => drag.current?.abort(), []);
  useLayoutEffect(() => {
    if (!drag.current) setWidth(previous => collapsed ? 64 : previous === 64 ? 280 : sidebarWidth(previous, appBar));
  }, [collapsed, appBar]);
  function begin(event: MouseEvent<HTMLDivElement>) {
    if (event.button !== 0 || drag.current || !owner.current()) return;
    const origin = event.screenX;
    const controller = new AbortController();
    drag.current = controller;
    const { signal } = controller;
    let small = collapsed;
    setResizing(true);
    dismiss(value => value + 1);
    function move(pointer: globalThis.MouseEvent) {
      if (!owner.current()) return;
      const next = sidebarWidth(width + origin - pointer.screenX, appBar);
      setWidth(next);
      if (small !== (next === 64)) {
        small = next === 64;
        onCollapse(small);
      }
    }
    function finish() {
      controller.abort();
      drag.current = null;
      setResizing(false);
    }
    document.addEventListener("mousemove", move, { signal });
    document.addEventListener("mouseup", pointer => { move(pointer); finish(); }, { signal });
    window.addEventListener("blur", finish, { signal });
  }
  const panelKey = `${revision}:${collapsed}`;
  return <aside className="fsb-sidebar" aria-label={t("TdEu5X")} data-collapsed={collapsed} style={{ width, "--fsb-width": `${width}px` } as CSSProperties}>
    <div className={cx("fsb-resizeHandle wc-focus-ring", resizing && "fsb-dragging")} role="separator" tabIndex={0} aria-orientation="vertical"
      aria-label={t("F3+Xei")} aria-valuenow={width} aria-valuemin={appBar ? 280 : 64} aria-valuemax={320} onMouseDown={begin}
      onKeyDown={event => {
        const next = resizeKey(width, event.key, appBar);
        if (next == null || !owner.current()) return;
        event.preventDefault();
        event.stopPropagation();
        setWidth(next);
        dismiss(value => value + 1);
        if (collapsed !== (next === 64)) onCollapse(next === 64);
      }} />
    <SidebarHeader key={panelKey} {...{ owner, collapsed, appBar, onCollapse, friends, outgoing, width, options, save }} />
    <div className="fsb-body">
      <IncomingRequests key={panelKey} owner={owner} collapsed={collapsed} rows={incoming} />
      <SidebarList owner={owner} friends={friends} options={options} collapsed={collapsed}
        empty={<SidebarEmpty key={panelKey} owner={owner} outgoing={outgoing} collapsed={collapsed} />} />
    </div>
  </aside>;
}

export function FriendsSidebar(props: PanelProps) {
  const owner = useSidebarOwner();
  const [session, setSession] = useState({ owner, key: 0 });
  if (owner !== session.owner) setSession({ owner, key: session.key + 1 });
  return owner && !(props.appBar && props.collapsed) ? <SidebarPanel key={session.key} owner={owner} {...props} /> : null;
}
