import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Button, ConfirmModal, FormDivider, Modal, Switch, Text, TextInput } from "@/components/common";
import { t, tx, type MessageKey } from "@/i18n";
import { CircleCheckIcon, CircleErrorIcon, EyeSlashIcon, SparklesIcon } from "@/icons";
import { DiscordAPIError } from "@/stores/actions/messages";
import type { CreatorPanelProps } from "@/stores/actions/serverCreator";
import {
  MAX_PUBLISHED_PRODUCTS, productChanges, productDraft, type CreatorProduct, type ProductDraft, type ProductRole,
} from "@/stores/actions/serverCreatorProducts";
import { creatorTeamsUrl } from "@/stores/actions/serverCreatorPayments";
import { productActions, productPrices } from "@/stores/actions/serverCreatorProductsActions";
import { contentLink } from "@/markdown/links";
import { snowflake } from "@/utils/snowflake";
import { openAlert } from "@/views/menus/alert";
import { RichTextField } from "../RichTextField";
import { ProductFiles, ProductImages, ProductPreview, ProductPrice, ProductRoleField } from "./ServerCreatorProductsFields";
import { productThumbnails } from "./serverCreatorProductsPresets";
import { openMonetizationTerms } from "./ServerCreatorTerms";
import "./saveBar.css";

interface EditorProps {
  panel: CreatorPanelProps;
  current: RefObject<CreatorPanelProps>;
  product?: CreatorProduct;
  disabled: boolean;
  setDirty(value: boolean): void;
  setWorking(value: boolean): void;
  accept(product: CreatorProduct): void;
  close(): void;
}

function productError(reason: unknown, toggle: boolean): MessageKey {
  if (reason instanceof DiscordAPIError) {
    switch (reason.code) {
      case 30065: return "04e8bO";
      case 210011: return "kZ6Tgg";
      case 210021: return "5q146K";
      case 210026: return "Zkhwex";
      case 210027: return "ZVV1gg";
      case 50186: return "ZaXBoD";
    }
  }
  return toggle ? "bvWf8T" : "4P+Xgt";
}

const TERMS_NOT_ACCEPTED = 210003;
const publishErrors: Record<number, [MessageKey, MessageKey] | undefined> = {
  30065: ["04e8bO", "uVN1Y5"], 210011: ["/yBjZy", "kZ6Tgg"], 210021: ["MeXDxg", "5q146K"], 210026: ["4hWo0C", "Zkhwex"], 210027: ["+CT/gV", "ZVV1gg"],
};

interface Editor {
  draft: ProductDraft;
  dirty: boolean;
  unsaved: boolean;
  saving?: "save" | "toggle";
  progress?: number;
  success?: MessageKey;
  error?: MessageKey;
  prices?: number[] | null;
  pendingRole?: ProductRole;
  change(values: Partial<ProductDraft>): void;
  save(toggle: boolean): Promise<void>;
  dismiss(): void;
  retry(): void;
}

function useProductEditor({ product, current, disabled, accept, setDirty, setWorking, close }: EditorProps): Editor {
  const [draft, setDraft] = useState(() => productDraft(product));
  const [pendingRole, setPendingRole] = useState<ProductRole>();
  const [saving, setSaving] = useState<"save" | "toggle">();
  const [progress, setProgress] = useState<number>();
  const [success, setSuccess] = useState<MessageKey>();
  const [error, setError] = useState<MessageKey>();
  const [prices, setPrices] = useState<number[] | null>();
  const [attempt, setAttempt] = useState(0);
  const request = useRef<AbortController | null>(null);
  const { dirty } = productChanges(product, draft, productThumbnails[0]);
  const unsaved = dirty || !!pendingRole || draft.role != null || draft.name !== (product?.name ?? "");
  useLayoutEffect(() => { setDirty(unsaved); }, [unsaved, setDirty]);
  useLayoutEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    let mounted = true;
    void productPrices(current.current).then((tiers) => { if (mounted) setPrices(tiers); }, () => { if (mounted) setPrices(null); });
    return () => { mounted = false; };
  }, [current, attempt]);
  function change(values: Partial<ProductDraft>) {
    if (disabled || pendingRole || request.current) return;
    setDraft((previous) => ({ ...previous, ...values }));
    setSuccess(undefined);
    setError(undefined);
  }
  async function save(toggle: boolean) {
    if (disabled || request.current || (toggle ? unsaved || !product : !dirty && !pendingRole)) return;
    if (draft.role && !draft.role.name.trim()) { setError("V0B/k6"); return; }
    if (!pendingRole && (toggle ? !product?.published : product?.published) && (!draft.name.trim() || !draft.description.trim() || !draft.price)) {
      setError("eJEUvD"); return;
    }
    const controller = new AbortController();
    request.current = controller;
    setSuccess(undefined); setError(undefined); setWorking(true); setSaving(toggle ? "toggle" : "save");
    const actions = productActions(() => current.current, product);
    try {
      if (pendingRole && product) {
        await actions.renameRole(product, pendingRole);
        setPendingRole(undefined);
      } else {
        const result = await actions.save(draft, productThumbnails[0], prices ?? [], toggle, controller.signal,
          (sent, total) => setProgress(total > 0 ? sent / total : undefined));
        if (controller.signal.aborted) return;
        accept(result.row);
        setDraft(productDraft(result.row));
        if (result.pendingRole) { setPendingRole(result.pendingRole); openAlert({ title: t("bvWf8T"), body: t("4P+Xgt") }); return; }
        if (toggle && result.row.published) { close(); return; }
      }
      setSuccess(toggle ? "3LUFnI" : product?.published ? "8fPiB3" : "3Rv4MB");
    } catch (reason) {
      if (controller.signal.aborted) return;
      if (toggle && reason instanceof DiscordAPIError && reason.code === TERMS_NOT_ACCEPTED) {
        const { guild, session } = current.current;
        openMonetizationTerms(guild.id, session);
        return;
      }
      const code = toggle && reason instanceof DiscordAPIError ? publishErrors[reason.code ?? 0] : undefined;
      const team = current.current.application?.team?.id;
      const payout = reason instanceof DiscordAPIError && reason.code === 210027 && snowflake(team) ? team : undefined;
      if (code) openAlert({ title: t(code[0]), body: tx(payout ? "j2VMk6" : code[1], {
        $link: (children, key) => <a key={key} {...contentLink(`${creatorTeamsUrl}/${payout}/payout-settings`)}>{children}</a>,
        $p: (children, key) => <p key={key}>{children}</p>, highlightHook: (children, key) => <strong key={key}>{children}</strong> }) });
      else openAlert({ title: t("bvWf8T"), body: tx(productError(reason, toggle), { $p: (children, key) => <p key={key}>{children}</p>,
        highlightHook: (children, key) => <strong key={key}>{children}</strong> }) });
    }
    finally {
      request.current = null;
      if (!controller.signal.aborted) { setWorking(false); setSaving(undefined); setProgress(undefined); }
    }
  }
  return { draft, dirty, unsaved, saving, progress, success, error, prices, pendingRole, change, save,
    dismiss: () => setSuccess(undefined), retry: () => { setPrices(undefined); setAttempt((n) => n + 1); } };
}

function Publish({ panel, product, disabled, editor, downloads }: EditorProps & { editor: Editor; downloads: boolean }) {
  const published = !!product?.published;
  const limit = !published && panel.products.filter((row) => row.published).length >= MAX_PUBLISHED_PRODUCTS;
  const blocked = !product || editor.unsaved || limit;
  return <aside className="creatorProductsSide">
    <div className="creatorProductsPublish" data-ready={!blocked && !published}>
      <div><div><Text variant="body-sm/semibold" color="text-strong">{t(published ? "Vaaagc" : "oI8aQf")}</Text>
        <Text variant="body-sm/normal">{t(published ? "0r6pbG" : "8MMHYG")}</Text></div>
      <Button variant={published ? "danger" : "expressive"} icon={published ? EyeSlashIcon : SparklesIcon} iconPosition="end"
        onClick={() => void editor.save(true)} disabled={disabled || blocked} submitting={editor.saving === "toggle"}>{t(published ? "DlJOvl" : "X7YGXE")}</Button></div>
      {blocked && <Text variant="body-sm/normal" color="text-muted">{limit ? t("IqWPVt", { maxProducts: MAX_PUBLISHED_PRODUCTS }) : t(published ? "0NQ00t" : "Ax89/c")}</Text>}
    </div>
    <FormDivider />
    <Text tag="h2" variant="body-sm/medium" color="text-default">{t("6I7nQT")}</Text>
    <Text variant="body-xs/normal" color="text-muted">{t("Oq4dfU")}</Text>
    <ProductPreview product={product} draft={editor.draft} downloads={downloads} />
  </aside>;
}

function Benefit({ label, checked, disabled, warning, onChange }: { label: string; checked: boolean; disabled: boolean; warning?: boolean; onChange(value: boolean): void }) {
  return <div className="creatorProductsBenefit"><Text variant="body-sm/medium" color={disabled ? "text-muted" : "text-default"}>{label}</Text>
    {warning && <CircleErrorIcon size="xs" color="var(--text-feedback-warning)" />}
    <Switch aria-label={label} checked={checked} disabled={disabled} onChange={onChange} /></div>;
}

function Footer({ editor, product, disabled, downloads, toggleFiles }: {
  editor: Editor; product?: CreatorProduct; disabled: boolean; downloads: boolean; toggleFiles(value: boolean): void;
}) {
  const { draft, dirty, change, pendingRole, progress, success } = editor;
  const locked = disabled || !!pendingRole;
  return <div className="creatorProductsFooter">
    {progress != null && <progress max={1} value={progress} aria-label={t("23LeCD")} />}
    <div className="creatorProductsControls">
      <div><Benefit label={t("YzGIVF")} checked={!!draft.role || !!product?.role_id} disabled={locked || !!product?.role_id} warning={draft.role === null}
          onChange={(value) => change({ role: value ? { name: "", color: 0x99aab5 } : undefined })} />
        <Benefit label={t("C6wP2Q")} checked={downloads} disabled={locked || !!product?.attachments_count} onChange={toggleFiles} /></div>
      <Button variant="secondary" disabled={disabled || !dirty && !pendingRole} submitting={editor.saving === "save"}
        onClick={() => void editor.save(false)}>{t(pendingRole ? "w3ND8L" : product?.published ? "XYBEaV" : "ZCjwob")}</Button>
    </div>
    {success && <div role="status" className="saveBar creatorProductsSaved"><div className="creatorProductsSavedText"><CircleCheckIcon size="md" color="var(--control-connected-background-default)" secondaryColor="white" />
      <Text variant="body-md/medium">{t(success)}</Text></div>
      <Button size="small" variant="link" className="saveBarReset" onClick={editor.dismiss}>{t("T6QuWe")}</Button></div>}
  </div>;
}

export function ProductEditor(props: EditorProps) {
  const { product, panel, disabled, setWorking, close } = props;
  const editor = useProductEditor(props);
  const restricted = panel.guild.features.includes("CREATOR_MONETIZABLE_RESTRICTED");
  useEffect(() => {
    if (!restricted) return;
    close();
    openAlert({ title: t("OLf3xn"), body: t("90LBVr") });
  }, [restricted]);
  const { draft, change, prices, retry, unsaved, pendingRole, error } = editor;
  const [downloads, setDownloads] = useState(true);
  const [confirm, setConfirm] = useState<"close" | "files">();
  const fields = { product, draft, change, disabled: disabled || !!pendingRole };
  function clearFiles() { change({ files: [] }); setDownloads(false); }
  function toggleFiles(value: boolean) {
    if (!value && draft.files.length) setConfirm("files");
    else setDownloads(value);
  }
  return <Modal title={t("DnNl1T")} subtitle={t("Tu7f+f")} size="dynamic" className="creatorProductsEditor"
    dismissable={!panel.busy && !editor.saving} onClosing={() => {
      if (unsaved) { setConfirm("close"); return false; }
    }} onClose={close} footer={<Footer editor={editor} product={product} disabled={disabled} downloads={downloads} toggleFiles={toggleFiles} />}>
    <div className="creatorProductsColumns">
      <div className="creatorProductsForm">
        <TextInput label={t("Hsk7xT")} value={draft.name} required maxLength={100} disabled={fields.disabled} placeholder={t("/BiYSO")}
          error={error === "eJEUvD" && !draft.name.trim() ? t(error) : undefined} onChange={(name) => change({ name })} />
        <RichTextField className="creatorProductsText" label={t("QdKLyW")} value={draft.description} required max={1500} count="length" disabled={fields.disabled} placeholder={t("BFwyum")}
          error={error === "eJEUvD" && !draft.description.trim() ? t(error) : undefined} onChange={(description) => change({ description })} />
        <ProductPrice {...fields} prices={prices} retry={retry} error={error === "eJEUvD" && !draft.price ? t(error) : undefined} />
        <ProductImages key={product?.image_asset?.id ?? "new"} {...fields} reading={setWorking} />
        {downloads && <ProductFiles {...fields} archives={panel.guild.features.includes("GUILD_PRODUCTS_ALLOW_ARCHIVED_FILE")} />}
        <ProductRoleField {...fields} error={error === "V0B/k6" ? t(error) : undefined} />
      </div>
      <Publish {...props} editor={editor} downloads={downloads} />
    </div>
    {confirm === "files" && <ConfirmModal title={t("2WihyY")} confirmText={t("N86XcP")} onConfirm={clearFiles} onClose={() => setConfirm(undefined)}>{t("ixRBLh")}</ConfirmModal>}
    {confirm === "close" && <ConfirmModal title={t("FVDhIW")} confirmText={t("h0bti/")} cancelText={t("+WYo0m")} variant="danger"
      onClose={() => setConfirm(undefined)} onConfirm={close}>{t("Hgdhwb")}</ConfirmModal>}
  </Modal>;
}
