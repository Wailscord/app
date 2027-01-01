import { useEffect, useId, useRef, useState } from "react";
import { Button, Heading, Modal, Text } from "@/components/common";
import { t, tx } from "@/i18n";
import { ArrowLargeRightIcon, ChevronSmallDownIcon, DownloadIcon, GiftIcon, ImageFileIcon, LockIcon } from "@/icons";
import { useRole } from "@/stores/guild";
import { storeAssetURL } from "../roleSubscriptions";
import type { GuildProduct } from "./data";
import { downloadProductFile, type ServerPurchase } from "./purchase";
import "./serverShop.css";

export function ProductBanner({ product }: { product: GuildProduct }) {
  const asset = product.image_asset;
  return <div className="serverProductBanner">{asset ? <img alt="" src={storeAssetURL(product.application_id, asset, 600)} /> : <GiftIcon width={70} height={70} />}</div>;
}

export function ProductRole({ product }: { product: GuildProduct }) {
  const role = useRole(product.guild_id, product.role_id ?? "");
  if (!role) return null;
  return <div className="serverProductRole">{!product.has_entitlement && <LockIcon size="xs" />}
    <span style={{ backgroundColor: role.color ? `#${role.color.toString(16).padStart(6, "0")}` : undefined }} />{role.name}</div>;
}

function FileList({ product, download }: { product: GuildProduct; download?: (id: string) => void }) {
  return <ul className="serverProductFiles">{product.attachments?.map((file) => <li key={file.id}>
    <ImageFileIcon size="xs" /><span title={file.filename}>{file.filename}</span>
    {file.size != null && <small>{Math.round(file.size * 100 / 1048576) / 100}MB</small>}
    {download && <Button aria-label={`${t("t9bE9b")}: ${file.filename}`} icon={DownloadIcon} size="small" onClick={() => download(file.id)} />}
  </li>)}</ul>;
}

export function ProductContents({ product }: { product: GuildProduct }) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  if (!product.attachments?.length) return <ProductRole product={product} />;
  return <div className="serverProductContents">
    <button className="wc-focus-ring" aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(!expanded)}>
      <Text tag="span" variant="body-sm/medium">{t(expanded ? "DKNxgB" : "ESEKua")}</Text><ChevronSmallDownIcon size="sm" /></button>
    {expanded && <div id={id}><h4>{t("DWYJua")}</h4><FileList product={product} />
      {product.role_id && <><h4>{t("o9xphc")}</h4><ProductRole product={product} /></>}
    </div>}
  </div>;
}

export function ProductDownload({ product }: { product: GuildProduct }) {
  const [files, showFiles] = useState(false);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  async function download(id: string) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    try { await downloadProductFile(product, id, controller.signal); }
    catch { if (!controller.signal.aborted) setError(true); }
    finally { request.current = null; setBusy(false); }
  }
  const attachments = product.attachments;
  if (!attachments?.length) return <Button variant="secondary" disabled>{t("RcTOGF")}</Button>;
  const multiple = attachments.length > 1;
  return <>
    <Button submitting={busy} icon={multiple ? ArrowLargeRightIcon : DownloadIcon} iconPosition="end"
      onClick={() => multiple ? showFiles(true) : void download(attachments[0].id)}>{t(multiple ? "UyuiUE" : "t9bE9b")}</Button>
    {files && <Modal title={product.name} aria-label={t("3jaCac")} subtitle={t("6dOuaP", { count: attachments.length })}
      onClose={() => { request.current?.abort(); showFiles(false); }}>
      <FileList product={product} download={download} />
    </Modal>}
    {error && <Modal title={t("R0RpRX")} onClose={() => setError(false)}>{t("eAn6z2")}</Modal>}
  </>;
}

export function ServerReceipt({ order, total, onClose }: { order: ServerPurchase; total?: string; onClose: () => void }) {
  const product = order.ownedProduct;
  const role = useRole(product?.guild_id ?? "", product?.role_id ?? "");
  if (!product) return <Modal title={t("OCwKlu")} onClose={onClose}>{t("VQ0lXY")}</Modal>;
  return <Modal title={t("dhAgv3")} onClose={onClose} footer={<Button onClick={onClose}>{t("NX+WJN")}</Button>}>
    <div className="serverProductReceipt">
      <p>{tx("X6yvvo", { productName: product.name, emphasisHook: (children, key) => <strong key={key}>{children}</strong> })}</p>
      <p>{!!product.attachments?.length && t("A/RnkK")} {role && tx("IeJDKs", { roleName: role.name, emphasisHook: (children, key) => <strong key={key}>{children}</strong> })}</p>
      <p>{t("9S3QHF")}</p>
      <div className="serverProductSummary"><ProductBanner product={product} />
        <div><Text variant="body-md/medium" color="text-strong">{product.name}</Text><Text variant="body-xs/normal" color="text-muted" lineClamp={1}>{product.description}</Text></div>
        <div><Text variant="body-md/medium" color="text-strong">{total}</Text><Text variant="body-xs/normal" color="text-muted">{t("5dWOZX")}</Text></div></div>
      {(!!product.attachments?.length || product.role_id) && <div className="serverProductBenefits">
        {!!product.attachments?.length && <section><Heading level={4} variant="heading-sm/semibold">{t("HOkHPB")}</Heading><FileList product={product} /><ProductDownload product={product} /></section>}
        {product.role_id && <section><Heading level={4} variant="heading-sm/semibold">{t("gWBNet")}</Heading><ProductRole product={product} /></section>}
      </div>}
    </div>
  </Modal>;
}
