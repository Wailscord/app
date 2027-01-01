import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { Button, ContextMenu, Heading, MenuCheckboxItem, MenuItem, MenuSeparator, Popout, Spinner, Text, Tooltip, cx, useEscapeLayer } from "@/components/common";
import type { User } from "@/discord/types";
import { t, tx, type TagHandler } from "@/i18n";
import { CircleInformationIcon, DragIcon, EyeSlashIcon, LinkExternalSmallIcon, MoreHorizontalIcon, ShopIcon } from "@/icons";
import { openContentLink } from "@/markdown/links";
import { navigate } from "@/router";
import type { UserProfile } from "@/stores/actions/misc";
import { loadMyWishlist, nitroWishlistSku, useMyWishlist, useOwnerWishlist } from "@/stores/actions/wishlist";
import { useCurrentUser } from "@/stores/user";
import { openGameProfile } from "@/views/gameProfile/open";
import type { ProfileWishlist } from "./contentTypes";
import { BrowseShop, WishlistCard, useWishlist, type WishlistShop } from "./ProfileWishlist";
import { WishlistButton, applyWishlistChange } from "./WishlistButton";
import { WishlistSuggestions, useWishlistShops } from "./WishlistSuggestions";
import "./myWishlist.css";

type State = ReturnType<typeof useMyWishlist.getState>;
const help = "https://support.discord.com/hc/en-us/articles/4403147417623#h_01K6DY1CJBBQHBFPETCDTJHE9B";
const emphasizeHook: TagHandler = (children, key) => <strong key={key}>{children}</strong>;

function WishlistMenu({ state }: { state: State }) {
  const [open, setOpen] = useState(false);
  const visibility = state.settings?.visibility;
  return <Popout position="bottom" shouldShow={open} onRequestOpen={() => setOpen(true)} onRequestClose={() => setOpen(false)}
    renderPopout={({ closePopout }) => <ContextMenu inline onClose={closePopout} aria-label={t("GdNkvG")}>
      <MenuCheckboxItem id="wishlist-privacy-setting" label={t("b2nFyA")} subtext={t("dw58pE")} disabled={state.pending || visibility == null}
        checked={visibility === 1} action={() => void applyWishlistChange(state, { kind: "visibility", visibility: visibility === 1 ? 0 : 1 })} />
      <MenuSeparator />
      <MenuItem id="wishlist-help" label={t("hvVgAZ")} icon={LinkExternalSmallIcon} action={() => openContentLink(help)} />
    </ContextMenu>}>
    <Button size="small" variant="secondary" icon={MoreHorizontalIcon} aria-haspopup="menu" aria-label={t("UKOtz+")} />
  </Popout>;
}

function EmptyWishlist({ shops, onClose }: { shops: WishlistShop[]; onClose: () => void }) {
  return <div className="up-wishEmpty">
    <div><Heading variant="heading-sm/medium" color="text-strong">{t("HGnLLT")}</Heading>
      <Text variant="body-sm/normal">{t("/X1ny6")}</Text></div>
    <div className="up-wishActions">
      <Button size="small" icon={ShopIcon} onClick={() => { onClose(); navigate("/shop"); }}>{t("ZbS4QB")}</Button>
      {shops.length === 1 && <Button size="small" icon={ShopIcon} onClick={() => openGameProfile(shops[0].id, { initialTab: "commerce" })}>
        {t("HDT/rg", { applicationName: shops[0].name })}</Button>}
      {shops.length > 1 && <BrowseShop products={[]} shops={shops} gamesOnly />}
    </div>
  </div>;
}

type Move = { from: number; to: number; keyboard: boolean; list: ProfileWishlist };
function useReorder(state: State, list: ProfileWishlist, products: ReturnType<typeof useWishlist>["products"]) {
  const grid = useRef<HTMLUListElement>(null);
  const [moving, setMove] = useState<Move>();
  const move = moving?.list === list ? moving : undefined;
  const reorder = products.length > 1 && !state.pending;
  const focus = (index: number) => requestAnimationFrame(() => {
    const group = grid.current?.children[index];
    (group?.querySelector<HTMLButtonElement>(".up-wishHandle") ?? group?.querySelector<HTMLButtonElement>(".up-wishCard"))?.focus();
  });
  function cancel() {
    setMove(undefined);
    if (move?.keyboard) focus(move.from);
  }
  useEscapeLayer(cancel, !!move?.keyboard);
  function drop(to: number) {
    setMove(undefined);
    if (!move || !reorder) return;
    if (move.from === to) { if (move.keyboard) focus(to); return; }
    void applyWishlistChange(state, { kind: "move", sku: products[move.from].row.sku_id, target: products[to].row.sku_id }).then((ok) => {
      if (move.keyboard && state.session === useMyWishlist.getState().session) focus(ok ? to : move.from);
    });
  }
  function start(index: number, keyboard: boolean) {
    if (!reorder) return;
    setMove({ from: index, to: index, keyboard, list });
    if (keyboard) focus(index);
  }
  function keyboard(event: KeyboardEvent, index: number) {
    if (!reorder) return;
    const toggle = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "d";
    if (!move?.keyboard && !toggle) return;
    if (toggle || event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (!event.repeat) { if (move?.keyboard) drop(move.to); else start(index, true); }
      return;
    }
    if (!move || !grid.current) return;
    const layout = getComputedStyle(grid.current);
    const columns = layout.gridTemplateColumns.split(" ").length;
    const rtl = layout.direction === "rtl" ? -1 : 1;
    let next = move.to;
    switch (event.key) {
      case "Home": next = 0; break;
      case "End": next = products.length - 1; break;
      case "ArrowUp": next -= columns; break;
      case "ArrowDown": next += columns; break;
      case "ArrowLeft": next -= rtl; break;
      case "ArrowRight": next += rtl; break;
      case "Tab": setMove(undefined); return;
      default: return;
    }
    event.preventDefault();
    next = Math.max(0, Math.min(products.length - 1, next));
    setMove({ ...move, to: next });
    grid.current?.children[next]?.scrollIntoView({ block: "nearest" });
  }
  function drag(event: DragEvent, index: number) {
    if (!reorder || (event.target as Element).closest(".up-heart")) { event.preventDefault(); return; }
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("application/x-discord-wishlist-item", products[index].row.sku_id);
    start(index, false);
  }
  return { grid, move, setMove, reorder, keyboard, drag, start, drop, focus };
}

function EditableWishlist({ state, list, user, shops, onClose }: {
  state: State; list: ProfileWishlist; user: User; shops: WishlistShop[]; onClose: () => void;
}) {
  const { products, ...cards } = useWishlist(list, false, true);
  const current = useCurrentUser();
  const isPrivate = state.settings?.visibility === 0;
  const addNitro = products.some((item) => item.row.sku_id === nitroWishlistSku) ? undefined :
    () => void applyWishlistChange(state, { kind: "add", sku: nitroWishlistSku });
  const { grid, move, setMove, reorder, keyboard, drag, start, drop, focus } = useReorder(state, list, products);
  return <>
    {(isPrivate || (state.settings?.visibility === 1 && current?.nsfw_allowed === false)) && <div className="up-wishPrivacy">
      {isPrivate ? <EyeSlashIcon size="xs" /> : <CircleInformationIcon size="xs" />}
      <Text variant="body-xs/normal" color="text-subtle">{t(isPrivate ? "RX7D9h" : "d78ChW")}</Text>
    </div>}
    <div className="up-wishHeader">
      <Text variant="body-xs/semibold" color="text-subtle">{t("r6Y1Lg", { count: list.wishlist_items.length })}</Text>
      <div className="up-wishActions"><BrowseShop owner products={products} shops={shops} onAddNitro={addNitro} onClose={onClose} /><WishlistMenu state={state} /></div>
    </div>
    <ul className="up-wishGrid" ref={grid} aria-busy={state.pending}>{products.map((product, index) => {
      const source = move?.from === index;
      const target = !source && move?.to === index;
      return <li key={product.row.sku_id} className={cx("up-wishEditable", source && "is-dragging", target && (move.from < index ? "is-after" : "is-before"))}
        aria-label={t("7SnyMA", { positionNumber: index + 1 })} draggable={reorder}
        onKeyDown={(event) => keyboard(event, index)} onDragStart={(event) => drag(event, index)} onDragEnd={() => setMove(undefined)}
        onDragOver={(event) => {
          if (!move || move.keyboard) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
          if (move.to !== index) setMove({ ...move, to: index });
        }} onDrop={(event) => {
          if (move && !move.keyboard) { event.preventDefault(); drop(index); }
        }}>
        <WishlistCard product={product} user={user} pricing={list.storefront_pricing} isNew={false} {...cards} />
        {products.length > 1 && <Tooltip text={tx("zvln/l", { emphasizeHook })} labelChild={false}>
          <button type="button" className="up-wishHandle wc-focus-ring" aria-label={t("n9T3Hi")} aria-keyshortcuts="Control+D Meta+D"
            aria-pressed={source && move.keyboard} aria-disabled={!reorder} onClick={() => move?.keyboard ? drop(index) : start(index, true)}>
            <DragIcon size="sm" color="currentColor" />
          </button>
        </Tooltip>}
        <WishlistButton profile skuId={product.row.sku_id} productName={product.name} hiddenUntilHover
          onRemoved={() => focus(Math.min(index, products.length - 2))} />
      </li>;
    })}</ul>
    <span className="up-wishLive" role="status">{move?.keyboard && t("7SnyMA", { positionNumber: move.to + 1 })}</span>
  </>;
}

export function MyWishlist({ user, profile, onClose }: { user: User; profile?: UserProfile; onClose: () => void }) {
  const state = useOwnerWishlist();
  const { shops, recommendationIds } = useWishlistShops(user.id, profile, state.list);
  const empty = !state.list?.wishlist_items.length;
  const section = useRef<HTMLElement>(null);
  useEffect(() => {
    if (empty && state.pending && section.current?.ownerDocument.activeElement === document.body) section.current.querySelector("button")?.focus();
  }, [empty, state.pending]);
  if (state.error) return <Button variant="secondary" onClick={() => void loadMyWishlist().catch(() => undefined)}>{t("7NqTJn")}</Button>;
  if (!state.loaded) return <Spinner />;
  return <section ref={section} className={cx("up-wishlist up-myWishlist", empty && "is-empty")} aria-label={t("7lZ31J")}>
    {!state.list || empty ? <EmptyWishlist shops={shops} onClose={onClose} /> :
      <EditableWishlist state={state} user={user} list={state.list} shops={shops} onClose={onClose} />}
    {recommendationIds && <WishlistSuggestions state={state} user={user} applicationIds={recommendationIds} />}
  </section>;
}
