import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button, Checkbox, ContextMenu, Heading, MenuItem, Popout, Scroller, Select, Spinner, Text, Tooltip } from "@/components/common";
import { t, type MessageKey } from "@/i18n";
import {
  BurgerIcon, CheckmarkLargeBoldIcon, ChevronSmallDownIcon, ClipsGalleryIcon, DyingRoseIcon, FiltersHorizontalIcon, JoystickIcon,
  MagicDoorIcon, NatureIcon, PawPrintIcon, TeacupIcon, ThemeMidnightIcon, VeinIcon,
} from "@/icons";
import {
  fetchShop, searchShop, shopCatalogPageSize, shopSort, type ShopCategory, type ShopFilters, type ShopHit, type ShopSort,
} from "@/stores/actions/shop";
import { assetURL } from "@/utils/cdn";
import { DiscoveryPages } from "./DiscoveryPages";
import { ShopFailure } from "./ShopCard";
import { useShopRequest } from "./useShopRequest";
import "./discovery.css";
import "./ShopCatalog.css";

export const shopKinds = [
  { tab: "avatar-decorations", type: "AVATAR_DECORATION", label: "dRZYNE", count: "s1UzGQ" },
  { tab: "profile-effects", type: "PROFILE_EFFECT", label: "1cNjtx", count: "v/7apu" },
  { tab: "nameplates", type: "NAMEPLATE", label: "V68Fqz", count: "ZWGN9T" },
  { tab: "profile-frames", type: "PROFILE_FRAME", label: "ecTJkR", count: "eu4eRy" },
  { tab: "bundles", type: "BUNDLE", label: "FYFpps", count: "fZ1rdk" },
] as const;

const browseKinds = [shopKinds[0], shopKinds[2], shopKinds[1], shopKinds[3], shopKinds[4]];

export function ShopNavigation({ tab, go, hosting }: { tab: string; go: (id: string) => void; hosting: boolean }) {
  const [open, show] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  function toggle(value: boolean) { clearTimeout(timer.current); show(value); }
  function hover(value: boolean) {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => show(value), 100);
  }
  function link(id: string, label: MessageKey) {
    return <a className="wc-focus-ring" href={`/shop?tab=${id}`} aria-current={tab === id ? "page" : undefined} onClick={(event) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      event.preventDefault(); toggle(false); go(id);
    }}>{t(label)}{id === "game-servers" && <span className="shop-server-beta">{t("oW0eUd")}</span>}</a>;
  }
  return <nav className="shop-nav" aria-label={t("5upuqx")}>
    {link("home", "xNiB/O")}
    <div onMouseEnter={() => hover(true)} onMouseLeave={() => hover(false)}>
      {link("catalog", "FshAeN")}
      <Popout shouldShow={open} onRequestClose={() => toggle(false)} onRequestOpen={() => toggle(true)}
        position="bottom" align="left" spacing={4} animation="none" renderPopout={({ closePopout }) =>
          <ContextMenu inline onClose={closePopout} aria-label={t("+w36yH")}>
            {browseKinds.map(({ tab, label }) => <MenuItem key={tab} id={tab} label={t(label)} action={() => go(tab)} />)}
            <MenuItem id="collabs" label={t("+W8gb+")} action={() => go("collabs")} />
            <MenuItem id="catalog" label={t("xFcotU")} action={() => go("catalog")} />
          </ContextMenu>}>
        <button className="wc-focus-ring" aria-haspopup="menu" aria-label={t("+w36yH")} onKeyDown={(event) => {
          if (event.key === "ArrowDown") { event.preventDefault(); toggle(true); }
        }}><ChevronSmallDownIcon size="sm" /></button>
      </Popout>
    </div>
    {link("orbs", "fG3RIg")}
    {hosting && link("game-servers", "vCzwM7")}
  </nav>;
}

const colors = [
  ["PURPLE", "#9b59b6", "kqUD4P"], ["BLUE", "#3498db", "qQTRae"], ["GREEN", "#2ecc71", "f/Ylk6"],
  ["BROWN", "#a0522d", "Sd/BMa"], ["YELLOW", "#f1c40f", "0fevYz"], ["ORANGE", "#e67e22", "ZE7weD"],
  ["RED", "#e74c3c", "hKJGOM"], ["PINK", "#ec407a", "HvLEGM"], ["WHITE", "#fff", "CB+lNO"], ["BLACK", "#262626", "dMey+v"],
] as const;
const themes = [
  ["ANIME", "aVBOKh", VeinIcon], ["GAMING", "3WoZBc", JoystickIcon], ["CUTE_COZY", "yuEmLj", TeacupIcon],
  ["SCI_FI", "mMvCHo", ThemeMidnightIcon], ["FOOD_DRINKS", "TlhOQC", BurgerIcon], ["FANTASY", "4IaUIM", MagicDoorIcon],
  ["ANIMALS_PETS", "w0nSG/", PawPrintIcon], ["NATURE", "cJng7v", NatureIcon], ["MOVIES_TV_SHOWS", "5mUvyM", ClipsGalleryIcon],
  ["DARK_MOODY", "MB9H5Z", DyingRoseIcon],
] as const;
const sorts: [ShopSort, MessageKey][] = [
  ["relevance", "XoeT/z"], ["recency", "51Bhiz"], ["price-asc", "m8RVU2"], ["price-desc", "zBwQJO"], ["popularity", "Y68e5p"],
];

function initialFilters(type?: string): ShopFilters {
  return { items: type && type !== "collabs" ? [type] : [], colors: [], themes: [], collabs: type === "collabs", orbs: false };
}

function FilterPanel({ filters, change, clear }: {
  filters: ShopFilters; change: (filters: ShopFilters) => void; clear?: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  function toggle(field: "items" | "themes" | "colors", value: string) {
    const next = filters[field];
    change({ ...filters, [field]: next.includes(value) ? next.filter((v) => v !== value) : [...next, value] });
  }
  return <>
    <section><h3 ref={heading} tabIndex={-1}>{t("aDZysP")}</h3>
      {browseKinds.map(({ type, label }) =>
        <Checkbox key={type} checked={filters.items.includes(type)} onChange={() => toggle("items", type)}>{t(label)}</Checkbox>)}
    </section>
    <section><h3>{t("Vfebhe")}</h3>
      <Checkbox checked={filters.orbs} onChange={(orbs) => change({ ...filters, orbs })}>{t("AHHHgG")}</Checkbox>
      <Checkbox checked={filters.collabs} onChange={(collabs) => change({ ...filters, collabs })}>{t("+W8gb+")}</Checkbox>
    </section>
    <section><h3>{t("K1xGoG")}</h3><div className="shop-colors">{colors.map(([name, color, label]) => {
      const token = `COLLECTIBLES_COLOR_${name}`;
      const selected = filters.colors.includes(token);
      return <Tooltip key={name} text={t(label)}><button aria-pressed={selected} aria-label={t(label)} className="wc-focus-ring"
        onClick={() => toggle("colors", token)} style={{ backgroundColor: color }}>
        {selected && <CheckmarkLargeBoldIcon size="xs" color={name === "WHITE" || name === "YELLOW" ? "#222" : "white"} />}
      </button></Tooltip>;
    })}</div></section>
    <section><h3>{t("YieJl5")}</h3><div className="shop-themes">{themes.map(([name, label, Icon]) => {
      const token = `COLLECTIBLES_THEME_${name}`;
      return <button key={token} aria-pressed={filters.themes.includes(token)} className="wc-focus-ring" onClick={() => toggle("themes", token)}>
        <Icon size="xs" />{t(label)}
      </button>;
    })}</div></section>
    {clear && <Button variant="secondary" fullWidth onClick={() => { clear(); heading.current?.focus(); }}>{t("jwH6KZ")}</Button>}
  </>;
}

function resultHeading(query: string, filters: ShopFilters, count: number) {
  if (query) return t("KJMJOz", { search: query.length > 40 ? `${query.slice(0, 40)}...` : query, count });
  const type = filters.items.length === 1 && !filters.collabs && shopKinds.find((kind) => kind.type === filters.items[0]);
  return t(type ? type.count : filters.collabs && !filters.items.length ? "TxoTTj" : "/rPvmQ", { count });
}

function usePanel() {
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const [media] = useState(() => matchMedia("(max-width: 1399px)"));
  const [visible, show] = useState(!media.matches);
  useEffect(() => {
    const resize = () => show(!media.matches);
    media.addEventListener("change", resize);
    return () => media.removeEventListener("change", resize);
  }, [media]);
  useEffect(() => {
    if (!visible || !media.matches) return;
    function outside(e: MouseEvent) {
      if (e.target instanceof Node && !panel.current?.contains(e.target) && !button.current?.contains(e.target)) show(false);
    }
    function escape(e: KeyboardEvent) {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault(); show(false); button.current?.focus();
    }
    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("mousedown", outside); document.removeEventListener("keydown", escape); };
  }, [visible, media]);
  return { visible, show, button, panel };
}

interface CatalogProps {
  query: string; clearQuery: () => void; initialType?: string;
  renderCategory: (category: ShopCategory) => ReactNode; renderHit: (entry: ShopHit) => ReactNode;
}

export function ShopCatalog({ query, clearQuery, initialType, renderCategory, renderHit }: CatalogProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const { visible, show, button, panel } = usePanel();
  const [state, setState] = useState(() => ({ filters: initialFilters(initialType), page: 1, query }));
  const { filters, page } = state;
  const [size, setSize] = useState(0);
  const sort = shopSort(filters, query);
  const relevant = !!(query || filters.themes.length || filters.colors.length);
  const filtered = !!(relevant || filters.items.length || filters.orbs || filters.collabs);
  const search = filtered || sort !== "recency";
  const limit = search ? size : shopCatalogPageSize;
  const change = (filters: ShopFilters) => setState({ filters, page: 1, query });
  if (state.query !== query) change(query ? { ...filters, sort: undefined } : filters);
  useLayoutEffect(() => {
    const node = grid.current;
    if (!node) return;
    const measure = () => {
      const columns = getComputedStyle(node).gridTemplateColumns.split(/\s+/).length;
      setSize(columns * 5);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const load = useCallback(async (signal: AbortSignal) => search ? searchShop(filters, query, page, limit, signal) :
    fetchShop("catalog", page), [search, filters, query, page, limit]);
  const { data, failed, loading, retry } = useShopRequest(limit ? load : null);
  const last = data ? Math.ceil(data.total / limit) : 0;
  useEffect(() => {
    scroller.current?.scrollTo(0, 0);
    if (data && page > Math.max(1, last)) setState((old) => ({ ...old, page: Math.max(1, last) }));
  }, [data, last, page]);
  const hits = data && "hits" in data ? data.hits : undefined;
  return <div className="shop-browse">
    <Scroller className="shop-scroll" ref={scroller} type="auto">
      <div className="shop-inventory">
        <div className="shop-controls">
          <h2 role="status" aria-live="polite">{filtered && (loading ? t("/FaMSE") : data && resultHeading(query, filters, data.total))}</h2>
          <div className="shop-sort"><span>{t("uaX705")}</span>
            <Select value={sort} aria-label={t("uaX705")} onChange={(sort) => change({ ...filters, sort })}
              options={sorts.filter(([value]) => value !== "relevance" || relevant).map(([value, key]) => ({ value, label: t(key) }))} />
          </div>
          <Button ref={button} variant="secondary" icon={FiltersHorizontalIcon} iconPosition="end" aria-expanded={visible}
            onClick={() => show(!visible)}>{t(visible ? "fYtm6f" : "TeTYE+")}</Button>
        </div>
        {failed && <ShopFailure retry={retry} />}
        {loading && <div className="shop-status"><Spinner /></div>}
        {data && "categories" in data && data.categories.map(renderCategory)}
        {hits?.length === 0 && <div className="shop-nothing">
          <img width={209} height={101} alt="" src={assetURL("content/a72233587aaf964fc327663677974641a235719ad6445da58f931094cb799f66.png")} />
          <Heading level={2} variant="heading-xl/semibold">{t("oezC3x")}</Heading>
          <Text variant="body-md/medium">{t("Tc/Ndl")}</Text>
        </div>}
        <div className="shop-hits" ref={grid}>{hits?.map(renderHit)}</div>
        <DiscoveryPages current={page} last={last} onChange={(page) => setState({ ...state, page })} />
      </div>
    </Scroller>
    {visible && <aside ref={panel} className="shop-filters" aria-label={t("UdhTtk")}>
      <FilterPanel filters={filters} change={change} clear={filtered ? () => { change(initialFilters()); clearQuery(); } : undefined} />
    </aside>}
  </div>;
}
