import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Browser } from "@wailsio/runtime";
import { Button, CopyButton, Field, Modal, RadioGroup, Select, Text, TextArea, TextInput, useFieldIds } from "@/components/common";
import { t } from "@/i18n";
import { CheckmarkSmallIcon, CircleCheckIcon, CircleErrorIcon, ImageFileUpIcon, KeyIcon, TextIcon, UserIcon, WarningIcon } from "@/icons";
import { DiscordAPIError } from "@/stores/actions/messages";
import type { CreatorPanelProps } from "@/stores/actions/serverCreator";
import {
  canEnablePromo, creatorValues, descriptionLimit, editCreatorValues, promoColors, promoPageURL, validTrailer,
  type CreatorChanges, type CreatorValues,
} from "@/stores/actions/serverCreatorBasic";
import { saveCreatorSettings } from "@/stores/actions/serverCreatorBasicSave";
import { refreshed } from "@/stores/copyRefresh";
import { useRole } from "@/stores/guild";
import { storeAssetURL } from "@/utils/cdn";
import { readGuildSpaceImage } from "@/views/guildSpace/images";
import { EngagementSwitch } from "./ServerEngagementSwitch";
import "./serverCreatorBasic.css";

interface Fields {
  values: CreatorValues;
  disabled: boolean;
  change(edit: CreatorChanges): void;
}

function Section({ label, description, children }: { label: string; description: string; children: ReactNode }) {
  const id = useId();
  return <section aria-labelledby={id}>
    <div className="creatorBasicLabel">
      <Text id={id} variant="body-md/medium" color="text-strong">{label}</Text>
      <Text variant="body-sm/normal" color="text-subtle">{description}</Text>
    </div>
    {children}
  </section>;
}

function Exclusivity({ values, disabled, change, exclusive }: Fields & { exclusive: boolean }) {
  const [warning, setWarning] = useState(false);
  return <Section label={t("PAVi++")} description={t("x87YqH")}>
    <RadioGroup aria-label={t("PAVi++")} disabled={disabled} value={values.full_server_gate ? "all" : "some"} options={[
      { value: "some", label: t("rXqxhF"), description: t("yQiJne"), icon: TextIcon },
      { value: "all", label: t("WzC9s6"), description: t("WmagiB"), icon: KeyIcon },
    ]} onChange={(value) => {
      if (!exclusive && value === "all") setWarning(true);
      change({ full_server_gate: value === "all" });
    }} />
    {warning && <Modal size="small" title={t("dmVoOz")} subtitle={t("mtwzdD")} onClose={() => setWarning(false)}
      footer={<Button autoFocus onClick={() => setWarning(false)}>{t("NX+WJN")}</Button>} />}
  </Section>;
}

function CoverPhoto({ image, filename, disabled, reading, error, upload }: {
  image?: string; filename?: string; disabled: boolean; reading: boolean; error: string; upload(file: File): void;
}) {
  const ids = useFieldIds();
  const input = useRef<HTMLInputElement>(null);
  const choose = () => input.current?.click();
  const label = image ? t("W2YSXc", { filename: filename ?? t("jBSYCD") }) : t("Z37oSo");
  const hint = image ? t("9P8djr") : t("Z37oSo");
  return <Field ids={ids} label={t("0kpTpM")} description={t("i2rCwT")} disabled={disabled} error={error}>
    <input ref={input} hidden type="file" accept=".jpg,.jpeg,.jfif,.png,.gif,.webp,.avif" disabled={disabled} onChange={(event) => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (file) upload(file);
    }} />
    <button id={ids.controlId} className="creatorBasicCover wc-focus-ring" type="button" aria-label={label}
      aria-describedby={ids.descriptionId} disabled={disabled} onClick={choose}>
      {image && <img src={image} alt="" />}
      <span><ImageFileUpIcon size="md" />{hint}</span>
    </button>
    <Button aria-label={label} variant="secondary" disabled={disabled} submitting={reading} onClick={choose}>{hint}</Button>
  </Field>;
}

function ShopOrder({ values, disabled, change, products }: Fields & { products: boolean }) {
  return <>
    {products && <Section label={t("aaZ9pE")} description={t("TILN8u")}>
      <Select fullWidth disabled={disabled} aria-label={t("aaZ9pE")} placeholder={t("XqMe3N")}
        value={values.store_page_guild_products_default_sort?.toString()} options={[
          { value: "4", label: t("5tzSRP") }, { value: "2", label: t("WWIr54") },
          { value: "3", label: t("WlSInQ") }, { value: "1", label: t("uOU7P1") },
        ]} onChange={(value) => change({ store_page_guild_products_default_sort: Number(value) })} />
    </Section>}
    <Section label={t("+dtmw+")} description={t("n8WSWJ")}>
      <Select fullWidth disabled={disabled} aria-label={t("+dtmw+")} placeholder={t("XqMe3N")}
        value={values.server_shop_tab_order?.toString()} options={[
          { value: "2", label: t(refreshed("X6h2gz", "G3sQWo")) }, { value: "1", label: t("KzCF/6") },
        ]} onChange={(value) => change({ server_shop_tab_order: Number(value) })} />
    </Section>
  </>;
}

function hex(color: number) { return `#${color.toString(16).padStart(6, "0")}`; }

function AccentColor({ values, disabled, change }: Fields) {
  const name = useId();
  const selected = values.store_page_primary_color;
  return <Section label={t("W39uIL")} description={t("B6XtE7")}>
    <div className="creatorBasicAccent">
      <Text className="creatorBasicPreview" color="none" variant="body-md/medium" style={{ backgroundColor: hex(selected) }}>
        {t("l6iM36")}
      </Text>
      <div role="radiogroup" aria-label={t("W39uIL")} className="creatorBasicSwatches">
        {promoColors.map((color) => <label key={color} title={hex(color)} style={{ backgroundColor: hex(color) }}>
          <input type="radio" name={name} value={color} aria-label={hex(color)} checked={selected === color} disabled={disabled}
            onChange={() => change({ store_page_primary_color: color })} />
          {selected === color && <CheckmarkSmallIcon size="sm" color="currentColor" />}
        </label>)}
      </div>
    </div>
  </Section>;
}

function PromoPage({ values, disabled, change, url, published, savedTrailer }: Fields & {
  url?: string; published: boolean; savedTrailer?: string | null;
}) {
  const [linkError, setLinkError] = useState(false);
  const blocked = !values.store_page_enabled && !published;
  const trailer = values.store_page_trailer_url;
  const valid = validTrailer(trailer);
  return <>
    <section>
      <EngagementSwitch label={t("lwvl1g")} description={t("uU/69/")} disabled={disabled || blocked} checked={values.store_page_enabled}
        onChange={(store_page_enabled) => change({ store_page_enabled })} />
      {blocked && <Text variant="body-sm/normal" role="status" className="creatorBasicWarning">
        <WarningIcon size="refresh_sm" color="var(--text-feedback-warning)" />{t("mIgfEu")}
      </Text>}
    </section>
    <section>
      <TextInput label={t("N46WOv")} readOnly value={url ?? ""} disabled={disabled || !url} onFocus={(event) => event.currentTarget.select()}
        trailing={!disabled && url ? <CopyButton text={url} variant="brand" label={t("Mdk9+A")} /> : null} />
      <Button disabled={disabled || !url} onClick={async () => {
        if (!url) return;
        setLinkError(false);
        try { await Browser.OpenURL(url); }
        catch { setLinkError(true); }
      }}>{t("CaOYqc")}</Button>
      {linkError && <Text role="alert" color="text-feedback-critical">{t("4sILBU")}</Text>}
    </section>
    <AccentColor values={values} disabled={disabled} change={change} />
    <section>
      <TextInput label={t("k2yRvd")} description={t("amd996")} placeholder={t("+I4gdT")} value={trailer ?? ""} disabled={disabled}
        spellCheck={false} autoComplete="off" onChange={(value) => change({ store_page_trailer_url: value || null })}
        error={valid ? undefined : t("1kL79Q")} trailing={valid && trailer && trailer === savedTrailer ?
          <CircleCheckIcon size="refresh_sm" color="var(--text-feedback-positive)" /> : null} />
    </section>
    <Section label={t("AU2HU0")} description={t("iWBt3Q")}>
      <div className="creatorBasicCount">
        <UserIcon size="md" color="var(--icon-default)" />
        <EngagementSwitch label={t("hJsAPo")} description={t("hn65ET")} disabled={disabled} checked={values.store_page_show_subscriber_count}
          onChange={(store_page_show_subscriber_count) => change({ store_page_show_subscriber_count })} />
      </div>
    </Section>
  </>;
}

function useCreatorBasic(props: CreatorPanelProps) {
  const { guild, settings, section, groups, onState, session, update } = props;
  const everyone = useRole(guild.id, guild.id);
  const [changes, setChanges] = useState<CreatorChanges>({});
  const [filename, setFilename] = useState<string>();
  const [imageError, setImageError] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState<"reading" | "saving">();
  const latest = useRef(props);
  const dirty = Object.keys(changes).length !== 0;
  const busy = pending !== undefined;
  const disabled = props.readOnly || props.busy || busy;
  useLayoutEffect(() => { latest.current = props; });
  useLayoutEffect(() => () => onState({ dirty: false, busy: false }), [onState]);
  useLayoutEffect(() => onState({ dirty, busy }), [dirty, busy, onState]);

  const promo = section === "promo";
  const base = creatorValues(settings, guild, everyone);
  const values = { ...base, ...changes };
  const asset = settings.cover_image_asset;
  const image = changes.cover_image ?? (!promo && asset ? storeAssetURL(asset.application_id, asset.id, 520, asset.mime_type === "image/gif" ? "gif" : "webp") : undefined);
  const published = promo && canEnablePromo(groups);
  const missing = !promo && (!values.description || !image);
  const invalid = promo ? !validTrailer(values.store_page_trailer_url) || !!changes.store_page_enabled && !published : missing;

  function change(edit: CreatorChanges) {
    if (disabled) return;
    setError("");
    setChanges((prev) => editCreatorValues(base, prev, edit));
  }
  function reset() {
    setError("");
    setImageError("");
    setFilename(undefined);
    setChanges({});
  }
  async function upload(file: File) {
    if (disabled) return;
    setImageError("");
    setPending("reading");
    try {
      const cover_image = await readGuildSpaceImage(file);
      session.assertCurrent();
      if (latest.current.readOnly) return;
      setFilename(file.name);
      change({ cover_image });
    } catch (reason) {
      setImageError(reason instanceof Error && !(reason instanceof DOMException) ? reason.message : t("+ITMYX"));
    } finally { setPending(undefined); }
  }
  async function save() {
    if (!dirty || disabled || invalid) return;
    setError("");
    setPending("saving");
    try {
      const accepted = await saveCreatorSettings(() => latest.current, changes);
      update({ settings: accepted });
      reset();
    } catch (reason) {
      setError(t(reason instanceof DiscordAPIError && reason.status === 429 ? "Whhv4w" : "iLdiqY"));
    } finally { setPending(undefined); }
  }
  return {
    fields: { values, disabled, change },
    cover: { image, filename, disabled, reading: pending === "reading", error: imageError, upload },
    exclusive: base.full_server_gate, canGate: !!everyone, published, error, dirty, busy, saving: pending === "saving",
    missing, invalid, reset, save,
  };
}

export default function ServerCreatorBasic(props: CreatorPanelProps) {
  const { settings, section } = props;
  const promo = section === "promo", products = section === "products";
  const form = useCreatorBasic(props);
  const { fields, error, dirty, busy, saving, missing, invalid, reset, save } = form;
  const { values, disabled, change } = fields;
  return <div className="serverCreatorBasic">
    {products && <Text variant="body-sm/normal" className="creatorBasicInfo" role="note">
      <CircleErrorIcon size="refresh_sm" />{t("WMyX2+")}
    </Text>}
    {error && <Text role="alert" color="text-feedback-critical">{error}</Text>}
    {promo ? <PromoPage {...fields} url={promoPageURL(settings.store_page_slug)} published={form.published} savedTrailer={settings.store_page_trailer_url} /> : <>
      {!products && <Exclusivity {...fields} disabled={disabled || !form.canGate} exclusive={form.exclusive} />}
      <section>
        <TextArea label={t("1+Ho1X")} placeholder={t(products ? "SD6LRZ" : "aVhW/W")} value={values.description} autosize
          disabled={disabled} maxLength={descriptionLimit} onChange={(description) => change({ description })} />
      </section>
      <section>
        <CoverPhoto {...form.cover} />
      </section>
      <ShopOrder {...fields} products={products} />
    </>}
    {dirty && <div className="serverEditorNotice">
      <Text role="status">{missing ? t("6HRvit") : t("GP7JLE")}</Text>
      <Button variant="secondary" disabled={busy || props.busy} onClick={reset}>{t("Rtib2H")}</Button>
      <Button disabled={disabled || invalid} submitting={saving} onClick={save}>{t("XYBEaV")}</Button>
    </div>}
  </div>;
}
