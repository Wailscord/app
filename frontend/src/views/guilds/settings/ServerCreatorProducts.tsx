import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button, ContextMenu, Heading, MenuItem, MenuSeparator, Modal, Text, type MenuPosition } from "@/components/common";
import { t, tx } from "@/i18n";
import { DownloadIcon, ImageFileIcon, LinkIcon, MoreVerticalIcon, PencilIcon, PlusSmallIcon, SparklesIcon } from "@/icons";
import { proxied } from "@/platform/native";
import type { CreatorPanelProps } from "@/stores/actions/serverCreator";
import { productOrder, type CreatorProduct } from "@/stores/actions/serverCreatorProducts";
import { productActions } from "@/stores/actions/serverCreatorProductsActions";
import { useRole } from "@/stores/guild";
import { billingMoney } from "@/views/billing/data";
import { ProductEditor } from "./ServerCreatorProductsEditor";
import { productImage, productType } from "./ServerCreatorProductsFields";
import "./serverCreatorProducts.css";

type Action = "edit" | "delete" | "download" | "unpublish" | "copy";
interface Dialog { kind: "edit" | "delete" | "download"; product?: CreatorProduct }

function EmptyProducts() {
  return <div className="creatorProductsEmpty">
    <div>{(["73h51J", "gbjs/6", "mCoH0V", "l/BuSI", "psQktv", "nMhIZQ", "0ItLmF", "yQHqsC"] as const)
      .map((key) => <span key={key}>{t(key)}</span>)}
      <Text variant="body-lg/medium" color="text-strong">{t("67arYL")}</Text>
    </div>
    <img alt="" src={proxied("https://cdn.discordapp.com/assets/server_products/storefront/preview-mural.png")} />
  </div>;
}

function ProductRow({ row, disabled, act }: { row: CreatorProduct; disabled: boolean; act(action: Action): void }) {
  const [menu, setMenu] = useState<MenuPosition>();
  const name = row.name || t("EmqIwl");
  const type = productType(!!row.role_id, !!row.attachments_count);
  const BadgeIcon = row.published ? SparklesIcon : PencilIcon;
  return <li className="creatorProductsRow" data-disabled={disabled || undefined} onContextMenu={(event) => {
    event.preventDefault();
    if (!disabled) setMenu({ x: event.clientX, y: event.clientY });
  }}>
    <button className="creatorProductsEdit wc-focus-ring" disabled={disabled} aria-label={t("X/yAKs", { productName: name })}
      onClick={() => act("edit")}>
      <img alt="" src={productImage(row)} />
      <span>
        <Text tag="span" variant="body-md/semibold" color="text-strong" lineClamp={2}>{name}</Text>
        <span className="creatorProductsMeta">{row.price_tier != null && <span>{billingMoney(row.price_tier, "usd")}</span>}{type && <span>{type}</span>}</span>
        <span className="creatorProductsBadge" data-published={row.published}>{t(row.published ? "I+02Gs" : "TgsPaP")}<BadgeIcon size="xs" /></span>
      </span>
    </button>
    {!disabled && <Button variant="icon-only" icon={MoreVerticalIcon} aria-haspopup="menu" aria-expanded={!!menu}
      aria-label={t("RtqjeB", { productName: name })} onClick={(event) => {
        const { right, top } = event.currentTarget.getBoundingClientRect();
        setMenu({ x: right, y: top });
      }} />}
    {menu && !disabled && <ContextMenu position={menu} aria-label={t("Z146dM")} onClose={() => setMenu(undefined)}>
      <MenuItem id="guild-product-edit" label={t("EEfce4")} icon={PencilIcon} action={() => act("edit")} />
      {row.published && <MenuItem id="guild-product-copy-link" label={t("XR26uj")} icon={LinkIcon} action={() => act("copy")} />}
      {!!row.attachments_count && <MenuItem id="guild-product-test-download" label={t("aXoI6U")} icon={DownloadIcon} action={() => act("download")} />}
      <MenuSeparator />
      {row.published && <MenuItem id="guild-product-unpublish" label={t("QrkMlN")} action={() => act("unpublish")} />}
      <MenuItem id="guild-product-delete" label={t("zWjqvB")} color="danger" action={() => act("delete")} />
    </ContextMenu>}
  </li>;
}

function ProductDialog({ product, deleting, busy, disabled, error, close, execute }: {
  product: CreatorProduct; deleting: boolean; busy: boolean; disabled: boolean; error: string; close(): void; execute(id?: string): void;
}) {
  const role = useRole(product.guild_id, product.role_id ?? "");
  const productName = product.name || t("EmqIwl");
  return <Modal title={deleting ? t("/gaTp6") : productName} dismissable={!busy} onClose={close}
    aria-label={deleting ? undefined : t("3jaCac")} subtitle={deleting ? undefined : t("6dOuaP", { count: product.attachments_count })}
    footer={deleting && <>
      <Button variant="secondary" disabled={busy} onClick={close}>{t("4gTnU0")}</Button>
      <Button variant="danger" submitting={busy} disabled={disabled} onClick={() => execute()}>{t("E4nVWA")}</Button>
    </>}>
    {deleting ? <div className="creatorProductsNotice">
      <Text>{tx("CPQsjo", { productName })}</Text>
      {role && <><Heading variant="heading-md/medium">{t("bi7buI")}</Heading><Text>{tx("4kglOW", { roleName: role.name })}</Text></>}
    </div> : <ul className="creatorProductsFiles">{product.attachments?.map((row) => <li key={row.id}>
      <ImageFileIcon size="xs" /><span>{row.filename}</span>{row.size != null && <small>{Math.round(row.size / 10485.76) / 100}MB</small>}
      <Button icon={DownloadIcon} size="small" aria-label={`${t("t9bE9b")}: ${row.filename}`} disabled={disabled} onClick={() => execute(row.id)} />
    </li>)}</ul>}
    {error && <Text color="text-feedback-critical" role="alert">{error}</Text>}
  </Modal>;
}

export default function ServerCreatorProducts(props: CreatorPanelProps) {
  const { products, readOnly, busy } = props;
  const current = useRef(props);
  const [dialog, setDialog] = useState<Dialog>();
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [dirty, setDirty] = useState(false);
  const pending = useRef(false);
  const rows = useMemo(() => products.toSorted(productOrder), [products]);
  const disabled = readOnly || busy || working || !props.application;
  useLayoutEffect(() => { current.current = props; });
  useLayoutEffect(() => { current.current.onState({ dirty, busy: working }); }, [dirty, working]);
  useLayoutEffect(() => () => current.current.onState({ dirty: false, busy: false }), []);
  function close() { setError(""); setDirty(false); setDialog(undefined); }
  function replace(previous: CreatorProduct | undefined, next: CreatorProduct) {
    const panel = current.current;
    panel.update({ products: previous ? panel.products.map((item) => item === previous ? next : item) : [...panel.products, next] });
  }
  async function act(kind: Action, product: CreatorProduct, confirm = false, fileId?: string) {
    if (pending.current || disabled || !current.current.products.includes(product)) return;
    setError(""); setCopied(false);
    pending.current = true;
    setWorking(true);
    const actions = productActions(() => current.current, product);
    try {
      if (kind === "copy" && product.published) {
        await navigator.clipboard.writeText(`https://discord.com/channels/${product.guild_id}/shop/${product.id}`);
        setCopied(true);
      } else if (kind === "unpublish") replace(product, await actions.unpublish());
      else if (kind === "delete" && confirm) {
        await actions.remove();
        const panel = current.current;
        panel.update({ products: panel.products.filter((row) => row !== product) });
        close();
      } else if (kind === "download" && fileId) await actions.download(fileId);
      else if (kind !== "copy") {
        let target = product;
        if (kind !== "delete" && product.attachments_count && !product.attachments) {
          target = await actions.details();
          replace(product, target);
        }
        setDialog({ kind, product: target });
      }
    } catch { setError(t(kind === "delete" ? "OzgkxM" : kind === "download" ? "eAn6z2" : "R0RpRX")); }
    finally { pending.current = false; setWorking(false); }
  }
  const target = dialog?.product;
  return <div className="creatorProducts">
    <Button disabled={disabled} icon={PlusSmallIcon} onClick={() => { setCopied(false); setError(""); setDialog({ kind: "edit" }); }}>{t("riG6Da")}</Button>
    {!dialog && error && <Text role="alert" color="text-feedback-critical">{error}</Text>}
    {copied && <Text role="status" color="text-feedback-positive">{t("XVvPjU")}</Text>}
    <Heading level={3} variant="heading-sm/semibold">{t(rows.length ? "RwuStQ" : "WKMcMW")}</Heading>
    {rows.length ? <ul className="creatorProductsList">{rows.map((row) => <ProductRow key={row.id} row={row} disabled={disabled} act={(action) => void act(action, row)} />)}</ul> : <EmptyProducts />}
    {dialog?.kind === "edit" && <ProductEditor current={current} panel={props} product={target} disabled={disabled} setDirty={setDirty} setWorking={setWorking}
      close={close} accept={(next) => { replace(target, next); setDialog({ kind: "edit", product: next }); }} />}
    {dialog && dialog.kind !== "edit" && target && <ProductDialog product={target} deleting={dialog.kind === "delete"} busy={working || busy} disabled={disabled}
      error={error} close={close} execute={(id) => void act(dialog.kind, target, true, id)} />}
  </div>;
}
