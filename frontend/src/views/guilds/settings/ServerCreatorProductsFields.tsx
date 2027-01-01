import { useRef, useState } from "react";
import { Button, ConfirmModal, Field, Popout, Text, TextInput, Tooltip, useFieldIds, TextButton } from "@/components/common";
import { announce } from "@/components/common/announce";
import { SearchableSelect } from "@/components/common/Select";
import { t, tx } from "@/i18n";
import { ArrowSmallRightIcon, EyeDropperIcon, ImageFileIcon, ImageFileUpIcon, ImagePlusIcon, PencilIcon, TrashIcon, UndoIcon, UserMinusIcon, XSmallIcon } from "@/icons";
import { MAX_PRODUCT_FILES, productFileError, type CreatorProduct, type ProductDraft, type ProductRole } from "@/stores/actions/serverCreatorProducts";
import { useRole } from "@/stores/guild";
import { rgbHex } from "@/utils/profileColors";
import { billingMoney } from "@/views/billing/data";
import { readGuildSpaceImage } from "@/views/guildSpace/images";
import { storeAssetURL } from "@/views/roleSubscriptions";
import { CustomColor, navigateSwatches } from "./GuildAppearance";
import { productThumbnails } from "./serverCreatorProductsPresets";
import { imageError } from "@/views/menus/imageError";

interface FieldProps {
  product?: CreatorProduct;
  draft: ProductDraft;
  disabled: boolean;
  change(values: Partial<ProductDraft>): void;
}

export function productImage(product?: CreatorProduct) {
  if (product?.image_asset) return storeAssetURL(product.application_id, product.image_asset, 600);
  return productThumbnails[0].data;
}

export function productType(role: boolean, downloads: boolean) {
  if (role) return t(downloads ? "ih4QMU" : "o9xphc");
  return downloads ? t("DWYJua") : undefined;
}

export function ProductPrice({ draft: { price }, change, disabled, prices, error, retry }: FieldProps & { prices?: number[] | null; error?: string; retry(): void }) {
  const ids = useFieldIds();
  const tiers = prices ?? (price != null ? [price] : []);
  return <Field ids={ids} required label={t("CAY/vh")} error={prices === null ? t("R0RpRX") : error}>
    <SearchableSelect label={t("CAY/vh")} value={price?.toString() ?? ""} text={price == null ? t("aI4J5H") : billingMoney(price, "usd")}
      maxVisibleItems={5} disabled={disabled || !tiers.length} onChange={(value) => change({ price: Number(value) })}
      options={(query) => tiers.map((tier) => ({ value: String(tier), label: billingMoney(tier, "usd") }))
        .filter((entry) => entry.value.includes(query) || entry.label.includes(query))} />
    {prices === null && <TextButton disabled={disabled} onClick={retry}>{t("w3ND8L")}</TextButton>}
  </Field>;
}

type Thumbnail = NonNullable<ProductDraft["image"]>;
export function ProductImages({ product, draft, change, disabled, reading }: FieldProps & { reading(value: boolean): void }) {
  const input = useRef<HTMLInputElement>(null);
  const saved = product?.image_asset ? productThumbnails.find((row) => row.name === product.image_asset?.filename)?.name ?? "custom-image" : productThumbnails[0].name;
  const selected = draft.image?.name ?? saved;
  const [custom, setCustom] = useState<{ data: string; filename?: string } | undefined>(() =>
    saved === "custom-image" ? { data: productImage(product) } : undefined);
  const [error, setError] = useState("");
  const ids = useFieldIds();
  function choose(image: Thumbnail) {
    change({ image: image.name === saved && (image.name !== "custom-image" || !custom?.filename) ? undefined : image });
  }
  async function pick(file: File) {
    reading(true);
    setError("");
    try {
      const data = await readGuildSpaceImage(file);
      setCustom({ data, filename: file.name });
      change({ image: { name: "custom-image", data } });
    } catch (reason) { setError(imageError(reason)); }
    finally { reading(false); }
  }
  function swatch(image: Thumbnail, alt: string) {
    const active = selected === image.name;
    return <button key={image.name} className="wc-focus-ring" disabled={disabled} role="radio" aria-checked={active}
      tabIndex={active ? 0 : -1} onClick={() => choose(image)}><img alt={alt} src={image.data} /></button>;
  }
  return <Field ids={ids} label={t("sqXj60")} description={t("yOU4Vm")} error={error}>
    <div className="creatorProductsImages">
      <input hidden ref={input} type="file" accept=".png,.jpeg,.jpg,.jfif,.webp,.gif,.avif" disabled={disabled} onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (file) void pick(file);
      }} />
      {custom ? <div className="creatorProductsImageTools">
        <Tooltip text={t("AQYXMO")}><button type="button" className="wc-focus-ring" aria-label={t("Qc9Lg6", { filename: custom.filename ?? t("SNPvSv") })} disabled={disabled} onClick={() => input.current?.click()}><PencilIcon size="xs" color="var(--interactive-text-default)" /></button></Tooltip>
        <Tooltip text={t("WxqWU0")}><button type="button" className="wc-focus-ring" aria-label={t("Z43V9S", { filename: custom.filename ?? t("SNPvSv") })} disabled={disabled} onClick={() => {
          if (selected === "custom-image") choose(productThumbnails[0]);
          setCustom(undefined);
        }}><TrashIcon size="xs" color="var(--icon-feedback-critical)" /></button></Tooltip>
      </div> : <button type="button" className="creatorProductsUpload wc-focus-ring" id={ids.controlId} disabled={disabled} onClick={() => input.current?.click()}>
        <ImagePlusIcon size="xs" /><Text tag="span" variant="body-xs/normal" color="text-muted">{t("MsUY/S")}</Text></button>}
      <div role="radiogroup" aria-label={t("fKzQj0")} onKeyDown={navigateSwatches}>
        {custom && swatch({ name: "custom-image", data: custom.data }, custom.filename ? t("Kw+5YX", { filename: custom.filename }) : t("SNPvSv"))}
        {productThumbnails.map((image) => swatch(image, image.alt))}
      </div>
    </div>
  </Field>;
}

export function ProductFiles({ draft: { kept, files }, change, disabled, archives }: FieldProps & { archives: boolean }) {
  const ids = useFieldIds();
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const [over, setOver] = useState(false);
  const count = kept.length + files.length;
  function add(selected: FileList) {
    if (disabled || !selected.length) return;
    const next = [...files, ...selected];
    const issue = productFileError(kept, next, archives);
    const message = issue ? t(issue, { maxAttachmentsCount: MAX_PRODUCT_FILES }) : "";
    setError(message);
    if (message) announce(message);
    else change({ files: next });
  }
  function remove(index: number) {
    setError("");
    if (index < kept.length) change({ kept: kept.filter((_, i) => i !== index) });
    else change({ files: files.filter((_, i) => i + kept.length !== index) });
  }
  return <Field ids={ids} label={t("zLrtkN")} error={error}>
    <div className="creatorProductsDrop" data-over={over || undefined}
      onDragOver={(event) => { event.preventDefault(); if (!disabled) setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(event) => { event.preventDefault(); event.stopPropagation(); setOver(false); add(event.dataTransfer.files); }}>
      <input type="file" hidden multiple ref={input} disabled={disabled} onChange={(event) => {
        if (event.currentTarget.files) add(event.currentTarget.files);
        event.currentTarget.value = "";
      }} />
      {over ? <><Text variant="body-md/semibold">{t("5eTk2g")}</Text><Text>{t("Ecxoxl")}</Text></> : <>
        <Button size="small" variant="secondary" icon={ImageFileUpIcon} id={ids.controlId} disabled={disabled || count >= MAX_PRODUCT_FILES} onClick={() => input.current?.click()}>{t("23LeCD")}</Button>
        <Text variant="body-xs/normal" color="text-muted">{t(archives ? "lvU6sr" : "DOXzIU", { fileUploadLimit: "1 GB" })}</Text>
      </>}
      {count > 0 && <ul aria-label={t("YZ6cTW")} className="creatorProductsFiles">
        {[...kept, ...files].map((row, i) => {
          const filename = "filename" in row ? row.filename : row.name;
          return <li key={"id" in row ? row.id : `${i}:${filename}`}><ImageFileIcon size="xs" color="var(--icon-muted)" /><Text tag="span" variant="body-sm/normal">{filename}</Text>
            <button type="button" className="wc-focus-ring" disabled={disabled} aria-label={t("1o5hyW", { attachment: filename })} onClick={() => remove(i)}><XSmallIcon size="xxs" /></button></li>;
        })}
      </ul>}
    </div>
  </Field>;
}

function RoleChip({ role }: { role: ProductRole }) {
  return <span className="creatorProductsRole"><span style={{ backgroundColor: rgbHex(role.color) }} /><Text tag="span" variant="body-xs/medium">{role.name}</Text></span>;
}

export function ProductRoleField({ product, draft: { role }, change, disabled, error }: FieldProps & { error?: string }) {
  const ids = useFieldIds();
  const existing = useRole(product?.guild_id, product?.role_id ?? "");
  const [confirm, setConfirm] = useState(false);
  if (existing && product?.role_id) return <Field ids={ids} label={t(role === null ? "ovXIrP" : "zIg9tw")} description={t(role === null ? "H7coX+" : "OfuEkP")}>
    <div className="creatorProductsBinding"><RoleChip role={existing} />
      {role === null ? <Button id={ids.controlId} variant="secondary" icon={UndoIcon} iconPosition="end" disabled={disabled} onClick={() => change({ role: undefined })}>{t("KkRpFi")}</Button> :
        <Button id={ids.controlId} variant="icon-only" icon={XSmallIcon} disabled={disabled} aria-label={t("N86XcP")} onClick={() => setConfirm(true)} />}
    </div>
    {confirm && <ConfirmModal title={t("Y3Hi3R")} confirmText={t("VawZVx")} cancelText={t("6y+3Bw")} onClose={() => setConfirm(false)}
      onConfirm={() => change({ role: null })}>
      <Text variant="body-md/normal" color="text-muted">{tx("i2x5aY", { roleName: existing.name, emphasisHook: (children, key) => <Text key={key} tag="span" variant="body-md/semibold" color="text-default">{children}</Text> })}</Text>
      <Text tag="h2" variant="body-md/medium" color="text-default" className="creatorProductsWarning"><UserMinusIcon size="sm" />{t("KWx4HY")}</Text>
      <Text variant="body-md/normal" color="text-muted">{t("hNHNph")}</Text>
      <Text tag="h2" variant="body-md/medium" color="text-default" className="creatorProductsWarning"><TrashIcon size="sm" />{t("WIPKAb")}</Text>
      <Text variant="body-md/normal" color="text-muted">{t("40shJX")}</Text>
    </ConfirmModal>}
  </Field>;
  if (!role) return null;
  return <Field ids={ids} required label={t("xZvFpA")} error={error}><div className="creatorProductsRoleForm">
    <TextInput autoFocus aria-label={t("xZvFpA")} maxLength={100} disabled={disabled} value={role.name} placeholder={t("oNauug")}
      onChange={(name) => change({ role: { ...role, name } })} />
    <Popout position="bottom" renderPopout={({ closePopout }) => <CustomColor color={role.color} close={closePopout}
      onChange={(color) => change({ role: { ...role, color } })} />}>
      <Button variant="icon-only" icon={EyeDropperIcon} aria-haspopup="dialog" disabled={disabled} aria-label={t("QLgdlS")}
        aria-description={t("Vlq/pH", { color: rgbHex(role.color) })} />
    </Popout>
    {role.name && <RoleChip role={role} />}
  </div></Field>;
}

export function ProductPreview({ product, draft, downloads }: Pick<FieldProps, "product" | "draft"> & { downloads: boolean }) {
  const existing = useRole(product?.guild_id, product?.role_id ?? "");
  const role = draft.role === null ? undefined : draft.role ?? existing;
  return <article className="creatorProductsPreview">
    <img alt="" src={draft.image?.data ?? productImage(product)} />
    <div>
      <Text tag="h2" variant="body-md/medium" color="text-strong">{draft.name || t("EmqIwl")}</Text>
      <Text variant="body-sm/normal" color="text-muted" lineClamp={1}>{draft.description || t("11NA2L")}</Text>
      <div className="creatorProductsPreviewMore"><Text tag="span" variant="body-sm/normal" color="interactive-text-hover">{t("5fmYjW")}</Text><ArrowSmallRightIcon size="xs" /></div>
      {role?.name && <RoleChip role={role} />}
    </div>
    <footer><div><Text variant="body-md/medium" color="interactive-text-active">{draft.price == null ? t("4uLhAp") : billingMoney(draft.price, "usd")}</Text>
      <Text variant="body-xs/normal">{productType(!!role, downloads)}</Text></div>
      <Button tabIndex={-1} aria-hidden>{t("xUi3BL")}</Button>
    </footer>
  </article>;
}
