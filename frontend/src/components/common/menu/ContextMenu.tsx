import { createContext, isValidElement, useContext, useEffect, useId, useMemo, useReducer, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject } from "react";
import { ArrowSmallLeftIcon, ChevronSmallRightIcon } from "@/icons";
import { t } from "@/i18n";
import { usePhone } from "@/platform/phone";
import { AnchoredLayer, Layer, useClickOutside, useEscapeLayer, useRestoreFocus } from "../layer/Layer";
import { Checkbox } from "../Checkbox";
import { RadioIndicator } from "../RadioGroup";
import { KeyCombo } from "../Misc";
import { Spinner } from "../Spinner";
import { useReducedMotion } from "../useReducedMotion";
import { cx } from "../cx";
import { childrenToEntries, navigable, type ItemEntry, type MenuEntry } from "./entries";
import { keyToNavAction, menuNavReducer, type NavAction } from "./navigation";
import "./menu.css";

export interface MenuPosition {
  x: number;
  y: number;
}

export const MenuPositionContext = createContext<MenuPosition | null>(null);

interface MenuCtx {
  navId: string;
  focusPath: string[];
  dispatch: (action: NavAction) => void;
  close: () => void;
  sheet: boolean;
}
const Ctx = createContext<MenuCtx | null>(null);

function useMenu(): MenuCtx {
  const ctx = useContext(Ctx);
  if (ctx == null) throw new Error("menu rows must render inside ContextMenu");
  return ctx;
}

function rowId(navId: string, path: string[]): string {
  return `${navId}-${path.join("--")}`;
}

function SheetCaret({ open }: { open: () => void }) {
  return <button type="button" className="menuSheetCaret" aria-label={t("UKOtz+")} onClick={(event) => { event.stopPropagation(); open(); }}>
    <ChevronSmallRightIcon size="custom" width={20} height={20} color="currentColor" />
  </button>;
}

function RowText({ entry }: { entry: Extract<MenuEntry, { type: "item" | "checkbox" | "radio" }> }) {
  const { iconLeft: Icon, subtextLineClamp: clamp } = entry;
  return <>
    {Icon && <div className="menuIconContainer menuIconLeft">
      {isValidElement(Icon) ? Icon : <Icon className="menuIcon" color="currentColor" size="custom" width={20} height={20} />}
    </div>}
    <div className="menuLabel">
      {entry.label}
      {entry.subtext != null && <div className={cx("menuSubtext body-xs/normal", clamp != null && "menuSubtextClamp")}
        style={clamp == null ? undefined : { WebkitLineClamp: clamp }}>{entry.subtext}</div>}
    </div>
  </>;
}

const emptyFaces = ["♫ (つ｡◕‿‿◕｡)つ ♪", "♫ ⊂(｡◕‿‿◕｡⊂) ♪"];

function EmptyMenu() {
  const still = useReducedMotion();
  const [face, setFace] = useState(0);
  useEffect(() => {
    if (still) return;
    const timer = setInterval(() => setFace((current) => 1 - current), 700);
    return () => clearInterval(timer);
  }, [still]);
  return <div className="menuItem menuLabelContainer colorDefault disabled"><div className="menuLabel menuEmpty">{emptyFaces[face]}</div></div>;
}

function run(entry: MenuEntry, close: () => void, event: MouseEvent | KeyboardEvent) {
  if (entry.type === "item") {
    entry.action?.(event);
    if (!entry.keepOpen && !(entry.keepOpenOnShift && event.shiftKey)) close();
  } else if (entry.type === "checkbox" || entry.type === "radio") {
    entry.action();
  }
}

function Row({ entry, path }: { entry: Exclude<MenuEntry, { type: "separator" | "group" }>; path: string[] }) {
  const { navId, focusPath, dispatch, close, sheet } = useMenu();
  const focused = focusPath.length === path.length && path.every((k, i) => focusPath[i] === k);
  const open = path.every((k, i) => focusPath[i] === k) && focusPath.length > path.length;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focused) ref.current?.scrollIntoView({ block: "nearest" });
  }, [focused]);
  const hasSub = entry.type === "item" && entry.children != null && entry.children.length > 0;
  const role = entry.type === "checkbox" ? "menuitemcheckbox" : entry.type === "radio" ? "menuitemradio" : "menuitem";
  const Icon = entry.type === "item" ? entry.icon : undefined;
  const openRow = () => dispatch({ type: "HOVER", path });
  return (
    <div
      ref={ref}
      id={rowId(navId, path)}
      role={role}
      tabIndex={-1}
      aria-disabled={entry.disabled || undefined}
      aria-checked={entry.type === "checkbox" || entry.type === "radio" ? entry.checked : undefined}
      aria-haspopup={hasSub || undefined}
      aria-expanded={hasSub ? open || focused : undefined}
      aria-owns={hasSub && (open || focused) ? `${rowId(navId, path)}-submenu` : undefined}
      data-menu-item="true"
      className={cx(entry.type === "control" ? "menuControlItem" : "menuItem menuLabelContainer", "colorDefault", entry.color && `color${entry.color.replace(/^./, (c) => c.toUpperCase())}`, focused && "focused", entry.disabled && "disabled")}
      onMouseEnter={sheet ? undefined : openRow}
      onClick={entry.disabled ? undefined : hasSub && !entry.action ? sheet ? openRow : undefined : (event) => run(entry, close, event)}
    >
      {entry.type === "control" ? (
        entry.control({ focused })
      ) : (
        <>
          <RowText entry={entry} />
          {entry.type === "item" && entry.shortcut != null && (
            <div className="menuShortcutContainer">
              <KeyCombo shortcut={entry.shortcut} dim />
            </div>
          )}
          {entry.type === "item" && entry.badge != null && <div className="menuBadgeContainer">{entry.badge}</div>}
          {entry.type === "item" && entry.loading && <div className="menuIconContainer"><Spinner type="pulsingEllipsis" /></div>}
          {isValidElement(Icon) ? Icon : Icon != null && (
            <div className="menuIconContainer">
              <Icon className="menuIcon" color="currentColor" size="custom" width={20} height={20} />
            </div>
          )}
          {entry.type === "checkbox" && (
            <div className="menuIconContainer">
              <Checkbox checked={entry.checked} disabled={entry.disabled} displayOnly />
            </div>
          )}
          {entry.type === "radio" && (
            <div className="menuIconContainer">
              <RadioIndicator selected={entry.checked} disabled={entry.disabled} standalone />
            </div>
          )}
          {hasSub && sheet && entry.action && !entry.disabled ? <SheetCaret open={openRow} /> : hasSub && (
            <div className="menuIconContainer">
              <ChevronSmallRightIcon className="menuCaret" size="custom" width={20} height={20} color="currentColor" />
            </div>
          )}
        </>
      )}
      {hasSub && (open || focused) && entry.type === "item" && <Submenu entries={entry.children ?? []} label={entry.label} path={path} anchor={ref} />}
    </div>
  );
}

function Rows({ entries, parent }: { entries: MenuEntry[]; parent: string[] }): ReactNode[] {
  const out: ReactNode[] = [];
  let pending = false;
  entries.forEach((e, i) => {
    if (e.type === "separator") {
      pending = false;
      out.push(<div key={`sep-${i}`} role="separator" className="menuSeparator" />);
      return;
    }
    if (e.type === "group") {
      if (e.items.length === 0) return;
      if (pending) out.push(<div key={`gsep-${i}`} role="separator" className="menuSeparator" />);
      out.push(
        <div key={e.id ?? `group-${i}`} role="group" aria-label={typeof e.label === "string" ? e.label : undefined}>
          {e.label != null && <div className="menuGroupLabel">{e.label}</div>}
          {Rows({ entries: e.items, parent })}
        </div>,
      );
    } else {
      out.push(<Row key={e.id} entry={e} path={[...parent, e.id]} />);
    }
    pending = true;
  });
  return out;
}

interface SubmenuProps {
  entries: MenuEntry[];
  label: ReactNode;
  path: string[];
  anchor: RefObject<HTMLDivElement | null>;
}

function Submenu({ entries, label, path, anchor }: SubmenuProps) {
  const { navId, dispatch, sheet } = useMenu();
  const back = () => dispatch({ type: "HOVER", path: path.slice(0, -1) });
  useEscapeLayer(back, sheet);
  if (sheet) return <Layer><div className="layer menuLayer menuSheet" onClick={(e) => e.stopPropagation()}>
    <div className="menu menuSubmenu" role="menu" id={`${rowId(navId, path)}-submenu`} aria-labelledby={rowId(navId, path)}>
      <button type="button" className="menuSheetBack" onClick={back}><ArrowSmallLeftIcon size="sm" color="currentColor" />{label}</button>
      <div className="menuScroller scroller-base scroller-thin">{Rows({ entries, parent: path })}</div>
    </div>
  </div></Layer>;
  return (
    <>
      <AnchoredLayer target={anchor} position="right" align="start" clampHeight className="menuLayer">
        {() => (
          <div className="menuSubmenuPaddingContainer" onClick={(e) => e.stopPropagation()}>
            <div className="menu menuSubmenu" role="menu" id={`${rowId(navId, path)}-submenu`} aria-labelledby={rowId(navId, path)}>
              <div className="menuScroller scroller-base scroller-thin">{Rows({ entries, parent: path })}</div>
            </div>
          </div>
        )}
      </AnchoredLayer>
    </>
  );
}

export interface ContextMenuProps {
  items?: MenuEntry[];
  onClose: () => void;
  position?: MenuPosition;
  variant?: "flexible" | "fixed";
  inline?: boolean;
  "aria-label"?: string;
  className?: string;
  children?: ReactNode;
}

function findEntry(entries: MenuEntry[], path: string[]): MenuEntry | undefined {
  let list: MenuEntry[] = entries;
  let found: MenuEntry | undefined;
  for (const key of path) {
    const flat = list.flatMap((e) => (e.type === "group" ? e.items : [e]));
    found = flat.find((e) => e.type !== "separator" && e.type !== "group" && e.id === key);
    list = found?.type === "item" ? (found.children ?? []) : [];
  }
  return found;
}

function focusFirst(initial: Parameters<typeof menuNavReducer>[0]) {
  const first = typeof document !== "undefined" && document.documentElement.classList.contains("keyboard-mode") ? initial.items.at(0) : undefined;
  return first ? { ...initial, focusPath: [first.key] } : initial;
}

export function ContextMenu({ items, onClose, position, variant = "flexible", inline = false, className, children, ...aria }: ContextMenuProps) {
  const navId = useId();
  const sheet = usePhone();
  const pointer = useContext(MenuPositionContext);
  const at = position ?? pointer ?? { x: 0, y: 0 };
  const entries = useMemo(() => items ?? childrenToEntries(children), [items, children]);
  const nav = useMemo(() => navigable(entries), [entries]);
  const [state, dispatch] = useReducer(menuNavReducer, { items: nav, focusPath: [], hovering: false }, focusFirst);
  useEffect(() => dispatch({ type: "UPDATE_ITEMS", items: nav }), [nav]);
  const menuRef = useRef<HTMLDivElement>(null);
  useRestoreFocus(menuRef);
  useEffect(() => {
    queueMicrotask(() => menuRef.current?.focus({ preventScroll: true }));
  }, []);
  useEscapeLayer(onClose);
  const outside = useMemo(() => [menuRef], []);
  useClickOutside(outside, onClose, true, ".menuLayer");
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.defaultPrevented || e.nativeEvent.isComposing) return;
    const document = e.currentTarget.ownerDocument;
    const view = document.defaultView;
    if (view && e.target instanceof view.Element && e.target.closest(".menuControlItem") != null) {
      const leaves = e.target instanceof view.HTMLInputElement && e.target.type === "text" && (e.key === "ArrowUp" || e.key === "ArrowDown");
      if (!leaves) return;
      menuRef.current?.focus({ preventScroll: true });
    }
    const action = keyToNavAction(e.key, document.dir === "rtl");
    if (action != null) {
      e.preventDefault();
      dispatch(action);
      return;
    }
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (e.repeat) return;
      const entry = findEntry(entries, state.focusPath);
      if (entry == null || entry.type === "separator" || entry.type === "group" || entry.disabled) return;
      if (entry.type === "item" && entry.children != null && entry.children.length > 0 && entry.action == null) dispatch({ type: "NAVIGATE_IN" });
      else run(entry, onClose, e);
    }
  };
  const ctx = useMemo(() => ({ navId, focusPath: state.focusPath, dispatch, close: onClose, sheet }), [navId, state.focusPath, onClose, sheet]);
  const target = useMemo(() => ({ left: at.x, top: at.y, width: 0, height: 0 }), [at.x, at.y]);
  const menu = (
    <div
      ref={menuRef}
      className={cx("menu", variant, className)}
      role="menu"
      tabIndex={-1}
      aria-label={aria["aria-label"]}
      aria-activedescendant={state.focusPath.length > 0 ? rowId(navId, state.focusPath) : undefined}
      onKeyDown={onKeyDown}
      onBlur={(e) => {
        const next = e.relatedTarget;
        const view = e.currentTarget.ownerDocument.defaultView;
        if (view && next instanceof view.Element && !e.currentTarget.contains(next) && !next.closest(".menuLayer")) onClose();
      }}
      onMouseLeave={sheet ? undefined : () => dispatch({ type: "LEAVE" })}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="menuScroller scroller-base scroller-thin">
        {entries.length === 0 ? <EmptyMenu /> : Rows({ entries, parent: [] })}
      </div>
    </div>
  );
  return (
    <Ctx.Provider value={ctx}>
      {sheet ? <Layer>
        <div className="scrim menuLayer menuSheetScrim" role="none" onClick={onClose} />
        <div className="layer menuLayer menuSheet">{menu}</div>
      </Layer> : inline ? menu : (
        <AnchoredLayer target={target} position="right" align="start" clampHeight className="menuLayer">
          {() => menu}
        </AnchoredLayer>
      )}
    </Ctx.Provider>
  );
}

export type { ItemEntry };
