import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button, Heading, Spinner, Text, TextButton, Tooltip } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import { t } from "@/i18n";
import { CirclePlusIcon, PencilIcon } from "@/icons";
import type { CreatorPanelProps } from "@/stores/actions/serverCreator";
import { submitTier, tierError, tierTarget, type TierCommand } from "@/stores/actions/serverCreatorTiers";
import { activeTier, MAX_TIERS, tierDraft, type TierDraft } from "@/stores/actions/serverCreatorTiersPolicy";
import { useGuildChannels } from "@/stores/channel";
import { keepTiers, openTiers, releaseTiers, type TierEditor as Editor } from "@/stores/tierDrafts";
import { getRole, useSortedRoles } from "@/stores/guild";
import { useCan } from "@/stores/permission";
import { Permissions } from "@/utils/permissions";
import { billingMoney } from "@/views/billing/data";
import { rolePeriod, type RoleListing } from "@/views/roleSubscriptions/data";
import { ControlField } from "./fields";
import { SaveBar } from "./SaveBar";
import { TierAdvanced, TierBasic, TierFlair, tierImage, TierSection, TierTrial, type TierFields } from "./ServerCreatorTiersFields";
import ServerCreatorTiersBenefits from "./ServerCreatorTiersBenefits";
import ServerCreatorTiersTemplates from "./ServerCreatorTiersTemplates";
import { TierBadge } from "./TierRows";
import "./serverCreatorTiers.css";

interface CardProps extends TierFields {
  dirty: boolean;
  error?: string;
  prices: number[];
  cancel(): void;
  submit(command: TierCommand): Promise<void>;
}

const starPath = "M7.33366 17.3333C6.95866 17.3333 6.62533 17.0833 6.53366 16.7166L5.78366 13.975C5.55033 13.125 4.88366 12.45 4.02533 12.225L1.28366 11.475C0.916992 11.375 0.666992 11.0416 0.666992 10.6666C0.666992 10.2916 0.916992 9.95829 1.28366 9.86663L4.02533 9.11663C4.87533 8.88329 5.55033 8.21663 5.77533 7.35829L6.52533 4.61663C6.62533 4.24996 6.95866 3.99996 7.33366 3.99996C7.70866 3.99996 8.04199 4.24996 8.13366 4.61663L8.88366 7.35829C9.11699 8.20829 9.78366 8.88329 10.642 9.10829L13.3837 9.85829C13.7503 9.95829 14.0003 10.2916 14.0003 10.6666C14.0003 11.0416 13.7503 11.375 13.3837 11.4666L10.642 12.2166C9.79199 12.45 9.11699 13.1166 8.89199 13.975L8.14199 16.7166C8.04199 17.0833 7.70866 17.3333 7.33366 17.3333ZM14.0003 7.33329C13.8087 7.33329 13.6503 7.20829 13.6003 7.02496L13.2253 5.64996C13.1087 5.22496 12.7753 4.89163 12.3503 4.77496L10.9753 4.39996C10.792 4.34996 10.667 4.19163 10.667 3.99996C10.667 3.80829 10.792 3.64996 10.9753 3.59996L12.3503 3.22496C12.7753 3.10829 13.1087 2.77496 13.2253 2.34996L13.6003 0.974959C13.6503 0.791626 13.8087 0.666626 14.0003 0.666626C14.192 0.666626 14.3503 0.791626 14.4003 0.974959L14.7753 2.34996C14.892 2.77496 15.2253 3.10829 15.6503 3.22496L17.0253 3.59996C17.2087 3.64996 17.3337 3.80829 17.3337 3.99996C17.3337 4.19163 17.2087 4.34996 17.0253 4.39996L15.6503 4.77496C15.2253 4.89163 14.892 5.22496 14.7753 5.64996L14.4003 7.02496C14.3503 7.20829 14.192 7.33329 14.0003 7.33329Z";

function Header({ name, image, listing, unsaved, children }: { name: string; image?: string; listing?: RoleListing; unsaved?: boolean; children: ReactNode }) {
  const plan = listing?.subscription_plans[0];
  return <div className="creatorTierHeader">
    <div className="creatorTierImage">{image ? <img src={image} alt={name} /> :
      <svg viewBox="0 0 18 18" width="24" height="24" aria-hidden><path d={starPath} fill="var(--primary-330)" /></svg>}</div>
    <div className="creatorTierLabel"><Text variant="body-md/medium" color="interactive-text-active">{name || t("QWhe9G")}</Text>
      <div className="creatorTierStatus">
        {listing && activeTier(listing) && !listing.published && <TierBadge draft text={t("vosPk5")} />}
        {listing && !activeTier(listing) && <TierBadge text={t("nhbtEl")} />}
        {unsaved && <TierBadge text={t("aiwXeq")} />}
        {plan && <Text variant="body-sm/normal" color="interactive-text-default">{billingMoney(plan.price, plan.currency)}/{rolePeriod(plan)}</Text>}
      </div></div>
    {children}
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
  const publish = <Button variant="secondary" disabled={lock || !listing || dirty || !!validation} submitting={disabled} onClick={() => void submit("publish")}>{t("Lj6R5m")}</Button>;
  return <div className="creatorTierCard">
    <Header name={draft.name} image={draft.image ?? tierImage(listing)} listing={listing} unsaved={!listing}>
      <div className="creatorTierActions"><TextButton variant="secondary" onClick={cancel} disabled={disabled}>{t("ETE/oC")}</TextButton>
        <Button title={dirty ? validation : undefined} onClick={() => void submit("save")} submitting={disabled} disabled={fields.disabled || !dirty || !!validation}>{t("R3BPH+")}</Button></div>
    </Header>
    <div className="creatorTierBody">
      {(error || unsafe) && <InlineNotice type="critical" role="alert">{error || t("RW4lJz")}</InlineNotice>}
      {!listing?.published && !archived && !panel.readOnly && <div className="creatorTierPublish">
        <div><Heading variant="heading-sm/semibold">{t("WOlcS8")}</Heading><Text variant="body-sm/normal">{t("rMulDT")}</Text></div>
        {!listing || dirty ? <Tooltip text={t("v7lRIh")}><div>{publish}</div></Tooltip> : publish}
      </div>}
      <TierBasic {...fields} />
      <TierSection title={t("YNw2Sm")} description={t("zMW5r0")}><ServerCreatorTiersBenefits {...fields} /></TierSection>
      <TierTrial {...fields} />
      <TierFlair {...fields} />
      {listing && <TierAdvanced panel={panel} listing={listing} disabled={lock || dirty} submit={submit} />}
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
    <ControlField label={t("72+Sos")} description={t("nHRSvM", { maxTiers: MAX_TIERS })}><div className="creatorTierList">
      {prices === undefined && <Spinner />}
      {prices === null && <InlineNotice type="critical" role="alert" action={{ text: t("w3ND8L"), onClick: retry }}>{t("+gWbn7")}</InlineNotice>}
      {listings.map((listing) => {
        const entry = editors.find((row) => row.draft.listing?.id === listing.id);
        if (entry) return render(entry);
        return <div className="creatorTierCard" key={listing.id}>
          <Header name={listing.name} image={tierImage(listing)} listing={listing}>
            <button type="button" className="creatorTierEdit wc-focus-ring" aria-label={t("2qPbmO")} disabled={busy}
              onClick={() => open(tierDraft(listing, getRole(guild.id, listing.role_id), trials.find((item) => item.id === listing.id)))}>
              <PencilIcon size="custom" width={24} height={24} /></button>
          </Header></div>;
      })}
      {additions.map(render)}
      <button className="creatorTierCreate wc-focus-ring" type="button" disabled={disabled} onClick={() => {
        if (guild.features.includes("ROLE_SUBSCRIPTIONS_ENABLED")) setSelecting(true);
        else start(tierDraft());
      }}><CirclePlusIcon size="custom" width={20} height={20} /><Text tag="span" variant="body-md/normal" color="interactive-text-active">{t("PiFnny")}</Text></button>
    </div></ControlField>
    <SaveBar open={dirty} locked={busy} onReset={reset} />
    {selecting && !full && prices && <ServerCreatorTiersTemplates panel={panel} prices={prices} occupied={occupied()} disabled={disabled} start={start} close={() => setSelecting(false)} />}
  </div>;
}
