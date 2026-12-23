import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button, ConfirmModal, FormItem, Popout, Select, Spinner, Switch, Text, TextArea, TextInput } from "@/components/common";
import { defaultRoleColor } from "@/discord/roleColors";
import { t } from "@/i18n";
import { CheckmarkLargeIcon, ChevronSmallDownIcon as Chevron, CirclePlusIcon, EyeDropperIcon, ImagePlusIcon, PencilIcon } from "@/icons";
import { emojiImageURL } from "@/markdown/emojiImage";
import type { CreatorPanelProps } from "@/stores/actions/serverCreator";
import { submitTier, tierError, tierTarget, type TierCommand } from "@/stores/actions/serverCreatorTiers";
import { activeTier, MAX_TIERS, tierDraft, TRIAL_LIMITS, type TierDraft } from "@/stores/actions/serverCreatorTiersPolicy";
import { useGuildChannels } from "@/stores/channel";
import { keepTiers, openTiers, releaseTiers, type TierEditor as Editor } from "@/stores/tierDrafts";
import { getRole, useSortedRoles } from "@/stores/guild";
import { useCan } from "@/stores/permission";
import { storeAssetURL } from "@/utils/cdn";
import { Permissions } from "@/utils/permissions";
import { perceivedBrightness, rgbHex } from "@/utils/profileColors";
import { roleIconSource } from "@/utils/roleIcon";
import { billingMoney } from "@/views/billing/data";
import { rolePeriod, type RoleListing } from "@/views/roleSubscriptions/data";
import { CustomColor, GuildColorPicker } from "./GuildAppearance";
import { RoleIconEditor } from "./RoleIcon";
import { readRoleImage } from "./roleIconFile";
import ServerCreatorTiersBenefits from "./ServerCreatorTiersBenefits";
import ServerCreatorTiersTemplates from "./ServerCreatorTiersTemplates";
import "./serverCreatorTiers.css";

export interface TierFields {
  panel: CreatorPanelProps;
  draft: TierDraft;
  disabled: boolean;
  change(patch: Partial<TierDraft>): void;
  run(work: () => Promise<void>): Promise<void>;
}

function Section({ title, description, children, expanded = false }: { title: string; description?: string; children: ReactNode; expanded?: boolean }) {
  const [open, setOpen] = useState(expanded);
  return <section className="creatorTierSection">
    <button className="creatorTierHeading wc-focus-ring" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
      <Text variant="heading-sm/semibold" color="text-strong">{title}</Text><Chevron size="sm" />
    </button>
    {open && <>{description && <Text variant="body-sm/normal" color="text-subtle">{description}</Text>}
      <div className="creatorTierSectionContent">{children}</div></>}
  </section>;
}

function tierImage(listing?: RoleListing) {
  return listing?.image_asset ? storeAssetURL(listing.application_id, listing.image_asset.id, 1024) : undefined;
}

function Basic({ draft, prices, change, disabled, run }: TierFields & { prices: number[] }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const image = draft.image ?? tierImage(draft.listing);
  const selectImage = () => fileInput.current?.click();
  return <Section title={t("iHU43+")} expanded>
    <div className="creatorTierColumns">
      <TextInput label={t("grbGJ+")} placeholder={t("So2/xP")} required maxLength={100} disabled={disabled}
        value={draft.name} onChange={(name) => change({ name })} />
      <FormItem title={t("Ibl4BR")} required><Select aria-label={t("Ibl4BR")} fullWidth disabled={disabled || !prices.length}
        value={draft.price?.toString()} placeholder={t("88XZDs")} maxVisibleItems={5} onChange={(price) => change({ price: Number(price) })}
        options={prices.map((price) => ({ value: String(price), label: billingMoney(price, "usd") }))} /></FormItem>
    </div>
    <TextArea label={t("1w2WcX")} placeholder={t("p7Jr4K")} rows={3} required value={draft.description}
      onChange={(description) => change({ description })} disabled={disabled} />
    <div className="creatorTierRow"><FormItem title={t("RUBM2q")} description={t("0iUofN")} required error={error}>
      <input hidden ref={fileInput} type="file" accept="image/png,image/jpeg" disabled={disabled} onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (file) void run(async () => {
          setError("");
          try { change({ image: await readRoleImage(file) }); }
          catch (cause) { setError(cause instanceof Error && !(cause instanceof DOMException) ? cause.message : t("+ITMYX")); }
        });
      }} />
      <Button variant="secondary" disabled={disabled} onClick={selectImage}>{t("MsUY/S")}</Button>
    </FormItem>
      <button className="creatorTierPicture wc-focus-ring" type="button" disabled={disabled} onClick={selectImage} aria-label={t("RUBM2q")}>
        {image ? <img src={image} alt="" /> : <ImagePlusIcon size="md" />}
      </button></div>
  </Section>;
}

function Trial({ draft, change, disabled }: TierFields) {
  const enabled = draft.trialDays != null;
  return <Section title={t("6anton")} description={t("urVijS")}>
    <div className="creatorTierRow"><Text variant="body-md/medium">{t("+hTmdb")}</Text>
      <Switch aria-label={t("+hTmdb")} disabled={disabled} checked={enabled} onChange={(on) => change({ trialDays: on ? 7 : null })} /></div>
    <FormItem title={t("m1KuWd")} description={t("NB9NLF")}>
      <Select fullWidth aria-label={t("m1KuWd")} placeholder={t("WZG1BU")} disabled={disabled || !enabled} value={draft.trialDays?.toString()}
        onChange={(value) => change({ trialDays: Number(value) })} options={[{ value: "1", label: t("jzH70Z", { days: 1 }) },
          { value: "7", label: t("XfSsr1", { defaultLimit: t("iVZYyl", { weeks: 1 }) }) }]} />
    </FormItem>
    <FormItem title={t("/JD9oe")} description={t("Cg5eBm")}>
      <Select fullWidth aria-label={t("/JD9oe")} disabled={disabled || !enabled} value={String(draft.trialLimit)}
        onChange={(value) => change({ trialLimit: value === "null" ? null : Number(value) })} options={[{ value: "null", label: t("zHfL6o") },
          ...TRIAL_LIMITS.map((limit) => ({ value: String(limit), label: String(limit) }))]} />
    </FormItem>
  </Section>;
}

interface TierColorProps { color: number; disabled: boolean; onChange(color: number): void }

function TierColor({ color, disabled, onChange }: TierColorProps) {
  const [last, setLast] = useState(color);
  const standard = color === defaultRoleColor, custom = standard ? last : color;
  const check = <CheckmarkLargeIcon size="custom" width={32} height={24} color={perceivedBrightness(color) < 204 ? "white" : "black"} />;
  const pick = (value: number) => { setLast(value); onChange(value); };
  return <div className="creatorTierColor">
    <div className="creatorTierColorFull"><GuildColorPicker label={t("6OUqDa")} defaultColor={defaultRoleColor} color={color} disabled={disabled} onChange={pick} /></div>
    <div className="creatorTierColorCompact" role="group" aria-label={t("FJjrI/")}>
      <div><button type="button" className="wc-focus-ring" disabled={disabled} aria-pressed={standard} aria-label={t("ZC69mL", { colorHex: rgbHex(defaultRoleColor) })}
        style={{ backgroundColor: rgbHex(defaultRoleColor) }} onClick={() => onChange(defaultRoleColor)}>{standard && check}</button>
        <Text variant="body-xs/normal" aria-hidden>{t("Mcfzar")}</Text></div>
      <div><button type="button" className="wc-focus-ring" disabled={disabled} aria-pressed={!standard} aria-label={t("3kiLZZ", { colorHex: rgbHex(color) })}
        style={{ backgroundColor: rgbHex(custom) }} onClick={() => onChange(custom)}>{!standard && check}</button>
        <Text variant="body-xs/normal" aria-hidden>{t("2ArXy1")}</Text>
        {!disabled && <Popout renderPopout={({ closePopout }) => <CustomColor color={color} close={closePopout} onChange={pick} />}>
          <button type="button" className="creatorTierDropper wc-focus-ring" aria-label={t("Qp04hK")}>
            <EyeDropperIcon size="custom" width={14} height={14} color={perceivedBrightness(custom) < 204 ? "white" : "black"} /></button>
        </Popout>}</div>
    </div>
  </div>;
}

function Flair({ panel: { guild }, draft, change, disabled }: TierFields) {
  const role = draft.listing && getRole(guild.id, draft.listing.role_id);
  const color = draft.color ?? role?.color ?? 0;
  const src = draft.icon ? draft.icon.icon ?? (draft.icon.unicode_emoji ? emojiImageURL(draft.icon.unicode_emoji) : undefined) : role && roleIconSource(role, 32);
  return <Section title={t("Ah+sQ9")} description={t("ixbWiB")}>
    <FormItem title={t("6OUqDa")}><TierColor color={color || defaultRoleColor}
      disabled={disabled} onChange={(value) => change({ color: value === defaultRoleColor ? 0 : Math.max(1, value) })} /></FormItem>
    <RoleIconEditor label="zn8/AX" description="AqHUrU" guildId={guild.id} src={src} enabled disabled={disabled} onChange={(icon) => change({ icon })} />
    <div className="creatorTierColumns">{["light", "dark"].map((theme) => <div key={theme} className={`creatorTierSample theme-${theme}`}>
      <Text variant="body-md/semibold" style={color ? { color: `#${color.toString(16).padStart(6, "0")}` } : undefined}>{t("cqpybK")}</Text>
      {src && <img src={src} width={18} height={18} alt="" />}
    </div>)}</div>
  </Section>;
}

function Advanced({ panel, listing, disabled, submit }: { panel: CreatorPanelProps; listing: RoleListing; disabled: boolean; submit(command: TierCommand): Promise<void> }) {
  const [confirm, setConfirm] = useState(false);
  const [count, setCount] = useState<number | null>();
  const [attempt, retry] = useState(0);
  const { session, guild } = panel;
  useEffect(() => {
    if (!listing.archived) return;
    let mounted = true;
    setCount(undefined);
    void session.request<Record<string, number>>("GET", `/guilds/${guild.id}/roles/member-counts`).then((counts) => {
      if (mounted) setCount(counts[listing.role_id] ?? 0);
    }, () => { if (mounted) setCount(null); });
    return () => { mounted = false; };
  }, [guild.id, listing.archived, listing.role_id, session, attempt]);
  const label = listing.archived ? t("2D14T0") : t("MS/4U1");
  const description = listing.archived ? t("Y4KjUN") : t("5/Jeg2");
  const action = t(listing.archived ? "GMtG6p" : "RL0wjm");
  const blocked = disabled || !!listing.archived && count !== 0;
  return <Section title={t("7Si8Ul")}>
    <FormItem title={label} description={description}>
      {listing.archived && count != null && count > 0 && <Text variant="body-sm/normal" color="text-feedback-critical">{t("ABeonY", { listingMemberCount: count })}</Text>}
      {listing.archived && count === null && <Button variant="link" onClick={() => retry(attempt + 1)}>{t("w3ND8L")}</Button>}
      <Button variant="danger" disabled={blocked} onClick={() => setConfirm(true)}>{action}</Button>
    </FormItem>
    {confirm && !blocked && <ConfirmModal title={t("8ZRTsv")} onClose={() => setConfirm(false)} variant="danger" confirmText={action} cancelText={t("ETE/oC")}
      onConfirm={() => { setConfirm(false); return submit(listing.archived ? "delete" : "archive"); }}>{description}</ConfirmModal>}
  </Section>;
}

interface CardProps extends TierFields {
  dirty: boolean;
  error?: string;
  prices: number[];
  cancel(): void;
  submit(command: TierCommand): Promise<void>;
}

function Header({ name, image, listing, children }: { name: string; image?: string; listing?: RoleListing; children: ReactNode }) {
  const plan = listing?.subscription_plans[0];
  const status = !listing ? t("aiwXeq") : !activeTier(listing) ? t("nhbtEl") : !listing.published ? t("vosPk5") : null;
  return <div className="creatorTierHeader">
    <div className="creatorTierPicture">{image ? <img src={image} alt="" /> : <ImagePlusIcon size="md" />}</div>
    <div className="creatorTierLabel"><Text variant="body-md/medium" color="interactive-text-active">{name || t("QWhe9G")}</Text>
      <div className="creatorTierInline">{status && <span className="creatorTierStatus" data-draft={listing && activeTier(listing)}>{status}</span>}
        {plan && <Text variant="body-sm/normal" color="interactive-text-default">{billingMoney(plan.price, plan.currency)}/{rolePeriod(plan)}</Text>}
      </div></div>
    <div className="creatorTierInline">{children}</div>
  </div>;
}

function EditorCard(props: CardProps) {
  const { panel, draft, prices, dirty, error, disabled, cancel, submit } = props;
  const { listing } = draft;
  const archived = listing && !activeTier(listing);
  const unsafe = !!listing && !tierTarget(panel.guild, listing);
  const validation = !archived && !panel.readOnly ? tierError(panel, draft, prices) : undefined;
  const lock = disabled || unsafe || panel.readOnly;
  const fields = { ...props, disabled: lock || !!archived };
  return <div className="creatorTierCard">
    <Header name={draft.name} image={draft.image ?? tierImage(listing)} listing={listing}>
      <Button size="small" variant="secondary" onClick={cancel} disabled={disabled}>{t("ETE/oC")}</Button>
      <Button size="small" onClick={() => void submit("save")} disabled={fields.disabled || !dirty || !!validation}>{t("R3BPH+")}</Button>
    </Header>
    <div className="creatorTierBody">
      {(error || validation || unsafe) && <Text variant="body-sm/normal" color="text-feedback-critical" role="alert">{error || validation || t("RW4lJz")}</Text>}
      {!listing?.published && !archived && !panel.readOnly && <div className="creatorTierNotice creatorTierRow">
        <div><Text variant="heading-sm/semibold">{t("WOlcS8")}</Text><Text variant="body-sm/normal">{t("rMulDT")}</Text></div>
        <Button size="small" variant="secondary" disabled={lock || !listing || dirty || !!validation}
          title={!listing || dirty ? t("v7lRIh") : undefined} onClick={() => void submit("publish")}>{t("Lj6R5m")}</Button>
      </div>}
      <Basic {...fields} />
      <Section title={t("YNw2Sm")} description={t("zMW5r0")}><ServerCreatorTiersBenefits {...fields} /></Section>
      <Trial {...fields} />
      <Flair {...fields} />
      {listing && <Advanced panel={panel} listing={listing} disabled={lock || dirty} submit={submit} />}
    </div>
  </div>;
}

function usePrices({ session, guild }: CreatorPanelProps) {
  const [prices, setPrices] = useState<number[] | null>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let mounted = true;
    setPrices(undefined);
    void session.request<number[]>("GET", "/store/price-tiers", undefined, { price_tier_type: ["1"], guild_id: [guild.id] }).then((value) => {
      if (mounted) setPrices(Array.isArray(value) && value.length && value.every((p) => Number.isSafeInteger(p) && p > 0) ? value : null);
    }, () => { if (mounted) setPrices(null); });
    return () => { mounted = false; };
  }, [guild.id, session, attempt]);
  return { prices, retry: () => retry(attempt + 1) };
}

function useEditors(panel: CreatorPanelProps, prices: number[]) {
  const [editors, setEditors] = useState<readonly Editor[]>(() => openTiers(panel.guild.id));
  const [working, setWorking] = useState(false);
  const pending = useRef(false), mounted = useRef(false);
  const { onState } = panel;
  const dirty = editors.some((item) => item.dirty);
  useLayoutEffect(() => keepTiers(panel.guild.id, editors), [panel.guild.id, editors]);
  useLayoutEffect(() => () => releaseTiers(panel.guild.id), [panel.guild.id]);
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useLayoutEffect(() => { onState({ dirty, busy: working }); }, [onState, dirty, working]);
  useLayoutEffect(() => () => onState({ dirty: false, busy: false }), [onState]);
  async function run(work: () => Promise<void>) {
    if (pending.current || panel.readOnly || panel.busy || !mounted.current) return;
    pending.current = true;
    setWorking(true);
    try { await work(); }
    finally { pending.current = false; if (mounted.current) setWorking(false); }
  }
  function open(draft: TierDraft) {
    const editor = { draft, dirty: !draft.listing, key: draft.listing?.id ?? crypto.randomUUID() };
    setEditors((rows) => [...rows, editor]);
  }
  function edit(editor: Editor, free: number[]) {
    const { key, draft } = editor;
    function replace(patch: Partial<Editor>) {
      if (mounted.current) setEditors((rows) => rows.map((row) => row.key === key ? { ...row, ...patch } : row));
    }
    const cancel = () => setEditors((rows) => rows.filter((row) => row.key !== key));
    const submit = (command: TierCommand) => run(async () => {
      let saved = draft;
      try {
        await submitTier(panel, draft, free, command, (next) => { saved = next; replace({ draft: next }); });
        if (!mounted.current) return;
        if (command === "delete") cancel();
        else replace({ draft: saved, dirty: false, error: undefined });
      } catch {
        replace({ error: command === "delete" ? t("9k8H/9") : command === "archive" ? t("up8gUr") : t("+gWbn7") });
      }
    });
    return <EditorCard key={key} panel={panel} draft={draft} dirty={editor.dirty} error={editor.error} prices={free} run={run}
      disabled={working || panel.busy} submit={submit} cancel={cancel} change={(patch) => {
        if (!panel.readOnly && !panel.busy) replace({ draft: { ...draft, ...patch }, dirty: true, error: undefined });
      }} />;
  }
  function occupied(skip?: Editor) {
    const taken = new Set<number>();
    for (const listing of panel.groups[0]?.subscription_listings ?? []) {
      if (listing.id !== skip?.draft.listing?.id && activeTier(listing) && listing.subscription_plans[0]) taken.add(listing.subscription_plans[0].price);
    }
    for (const row of editors) if (row !== skip && row.draft.price && (!row.draft.listing || activeTier(row.draft.listing))) taken.add(row.draft.price);
    return taken;
  }
  function render(row: Editor) {
    const taken = occupied(row);
    return edit(row, prices.filter((price) => !taken.has(price)));
  }
  return { editors, dirty, open, render, occupied, busy: working || panel.busy, reset: () => setEditors([]) };
}

export default function ServerCreatorTiers(panel: CreatorPanelProps & { openTemplate?: boolean }) {
  const { guild, groups, trials } = panel;
  const { prices, retry } = usePrices(panel);
  const { editors, dirty, open, render, occupied, busy, reset } = useEditors(panel, prices ?? []);
  const [selecting, setSelecting] = useState(!!panel.openTemplate && !panel.readOnly && guild.features.includes("ROLE_SUBSCRIPTIONS_ENABLED"));
  const listings = groups[0]?.subscription_listings ?? [];
  const additions = editors.filter((row) => !row.draft.listing);
  const full = listings.filter(activeTier).length + additions.length >= MAX_TIERS;
  const canManage = useCan(Permissions.MANAGE_ROLES, guild);
  useSortedRoles(guild.id);
  useGuildChannels(guild.id);
  const disabled = panel.readOnly || busy || full || !canManage || !prices;
  const start = (draft: TierDraft) => { if (!disabled) open(draft); setSelecting(false); };
  return <div className="creatorTiers">
    <Text variant="body-md/medium" color="text-strong">{t("72+Sos")}</Text>
    <Text variant="body-sm/normal" color="text-subtle">{t("nHRSvM", { maxTiers: MAX_TIERS })}</Text>
    <div className="creatorTierList">
      {prices === undefined && <Spinner />}
      {prices === null && <div className="creatorTierRow"><Text role="alert">{t("+gWbn7")}</Text><Button variant="secondary" onClick={retry}>{t("w3ND8L")}</Button></div>}
      {listings.map((listing) => {
        const entry = editors.find((row) => row.draft.listing?.id === listing.id);
        if (entry) return render(entry);
        return <div className="creatorTierCard" key={listing.id}>
          <Header name={listing.name} image={tierImage(listing)} listing={listing}>
            <Button icon={PencilIcon} variant="icon-only" size="small" aria-label={t("2qPbmO")} disabled={busy}
              onClick={() => open(tierDraft(listing, getRole(guild.id, listing.role_id), trials.find((item) => item.id === listing.id)))} />
          </Header></div>;
      })}
      {additions.map(render)}
      <button className="creatorTierAdd wc-focus-ring" type="button" disabled={disabled} onClick={() => {
        if (guild.features.includes("ROLE_SUBSCRIPTIONS_ENABLED")) setSelecting(true);
        else start(tierDraft());
      }}><CirclePlusIcon size="xs" />{t("PiFnny")}</button>
      {dirty && <Button variant="link" disabled={busy} onClick={reset}>{t("ka3Yhm")}</Button>}
    </div>
    {selecting && !full && prices && <ServerCreatorTiersTemplates panel={panel} prices={prices} occupied={occupied()} disabled={disabled} start={start} close={() => setSelecting(false)} />}
  </div>;
}
