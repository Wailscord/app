import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Button, ConfirmModal, Heading, Popout, Select, Text, TextArea, TextInput } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import { defaultRoleColor } from "@/discord/roleColors";
import { t } from "@/i18n";
import { CheckmarkLargeIcon, ChevronSmallDownIcon, EyeDropperIcon, ImageFileUpIcon, ImagePlusIcon } from "@/icons";
import { emojiImageURL } from "@/markdown/emojiImage";
import type { CreatorPanelProps } from "@/stores/actions/serverCreator";
import type { TierCommand } from "@/stores/actions/serverCreatorTiers";
import { TRIAL_LIMITS, type TierDraft } from "@/stores/actions/serverCreatorTiersPolicy";
import { getRole } from "@/stores/guild";
import { storeAssetURL } from "@/utils/cdn";
import { perceivedBrightness, rgbHex } from "@/utils/profileColors";
import { roleIconSource } from "@/utils/roleIcon";
import { billingMoney } from "@/views/billing/data";
import type { RoleListing } from "@/views/roleSubscriptions/data";
import { RoleMessagePreview } from "@/views/roleSubscriptions/RoleMessagePreview";
import { ControlField } from "./fields";
import { CustomColor, GuildColorPicker } from "./GuildAppearance";
import { ImageUploader } from "./ImageUploader";
import { IconPicker } from "./RoleIcon";
import { readRoleImage } from "./roleIconFile";
import { EngagementSwitch } from "./ServerEngagementSwitch";

export interface TierFields {
  panel: CreatorPanelProps;
  draft: TierDraft;
  disabled: boolean;
  change(patch: Partial<TierDraft>): void;
  run(work: () => Promise<void>): Promise<void>;
}

export function TierSection({ title, description, children, expanded = false }: { title: string; description?: string; children: ReactNode; expanded?: boolean }) {
  const [open, setOpen] = useState(expanded);
  const id = useId();
  return <section className="creatorTierSection">
    <button className="creatorTierHeading wc-focus-ring" type="button" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}>
      <Heading variant="heading-sm/semibold">{title}</Heading><ChevronSmallDownIcon size="md" />
    </button>
    {open && <div id={id}>{description && <Text variant="body-sm/normal" className="creatorTierIntro">{description}</Text>}
      <div className="creatorTierFields">{children}</div></div>}
  </section>;
}

export function tierImage(listing?: RoleListing) {
  return listing?.image_asset ? storeAssetURL(listing.application_id, listing.image_asset.id, 1024) : undefined;
}

export function TierBasic({ draft, prices, change, disabled, run }: TierFields & { prices: number[] }) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const image = draft.image ?? tierImage(draft.listing);
  const hint = t(image ? "9P8djr" : "MsUY/S");
  const pick = () => input.current?.click();
  return <TierSection title={t("iHU43+")} expanded>
    <div className="creatorTierColumns">
      <TextInput label={t("grbGJ+")} placeholder={t("So2/xP")} maxLength={100} disabled={disabled}
        value={draft.name} onChange={(name) => change({ name })} />
      <ControlField label={t("Ibl4BR")} disabled={disabled}><Select aria-label={t("Ibl4BR")} fullWidth disabled={disabled || !prices.length}
        value={draft.price?.toString()} placeholder={t("88XZDs")} maxVisibleItems={5} onChange={(price) => change({ price: Number(price) })}
        options={prices.map((price) => ({ value: String(price), label: billingMoney(price, "usd") }))} /></ControlField>
    </div>
    <TextArea label={t("1w2WcX")} placeholder={t("p7Jr4K")} rows={3} value={draft.description}
      onChange={(description) => change({ description })} disabled={disabled} />
    <div className="creatorTierAvatar"><ControlField label={t("RUBM2q")} description={t("0iUofN")} error={error} disabled={disabled}>
      <input hidden ref={input} type="file" accept="image/png,image/jpeg" disabled={disabled} onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (file) void run(async () => {
          setError("");
          try { change({ image: await readRoleImage(file) }); }
          catch (cause) { setError(cause instanceof Error && !(cause instanceof DOMException) ? cause.message : t("+ITMYX")); }
        });
      }} />
      <Button variant="secondary" disabled={disabled} onClick={pick}>{hint}</Button>
    </ControlField>
      <ImageUploader src={image} hint={hint} showIcon disabled={disabled} onOpen={pick} /></div>
  </TierSection>;
}

export function TierTrial({ draft, change, disabled }: TierFields) {
  const enabled = draft.trialDays != null, locked = disabled || !enabled;
  return <TierSection title={t("6anton")} description={t("urVijS")}>
    <EngagementSwitch label={t("+hTmdb")} disabled={disabled} checked={enabled} onChange={(on) => change({ trialDays: on ? 7 : null })} />
    <ControlField label={t("m1KuWd")} description={t("NB9NLF")} disabled={locked}>
      <Select fullWidth aria-label={t("m1KuWd")} placeholder={t("WZG1BU")} disabled={locked} value={draft.trialDays?.toString()}
        onChange={(value) => change({ trialDays: Number(value) })} options={[{ value: "1", label: t("jzH70Z", { days: 1 }) },
          { value: "7", label: t("XfSsr1", { defaultLimit: t("iVZYyl", { weeks: 1 }) }) }]} />
    </ControlField>
    <ControlField label={t("/JD9oe")} description={t("Cg5eBm")} disabled={locked}>
      <Select fullWidth aria-label={t("/JD9oe")} disabled={locked} value={String(draft.trialLimit)}
        onChange={(value) => change({ trialLimit: value === "null" ? null : Number(value) })} options={[{ value: "null", label: t("zHfL6o") },
          ...TRIAL_LIMITS.map((limit) => ({ value: String(limit), label: String(limit) }))]} />
    </ControlField>
  </TierSection>;
}

interface TierColorProps { color: number; disabled: boolean; onChange(color: number): void }

const contrast = (color: number) => perceivedBrightness(color) < 204 ? "var(--white)" : "var(--primary-530)";

function TierColor({ color, disabled, onChange }: TierColorProps) {
  const [last, setLast] = useState(color);
  const standard = color === defaultRoleColor, custom = standard ? last : color;
  const check = <CheckmarkLargeIcon size="custom" width={32} height={24} color={contrast(color)} />;
  const pick = (value: number) => { setLast(value); onChange(value); };
  return <div className="creatorTierColor">
    <div className="creatorTierColorFull"><GuildColorPicker label={t("6OUqDa")} defaultColor={defaultRoleColor} color={color} disabled={disabled} onChange={pick} /></div>
    <div className="creatorTierColorCompact" role="group" aria-label={t("FJjrI/")} data-disabled={disabled}>
      <div><button type="button" className="wc-focus-ring" disabled={disabled} aria-pressed={standard} aria-label={t("ZC69mL", { colorHex: rgbHex(defaultRoleColor) })}
        style={{ backgroundColor: rgbHex(defaultRoleColor) }} onClick={() => onChange(defaultRoleColor)}>{standard && check}</button>
        <Text variant="body-xs/normal" aria-hidden>{t("Mcfzar")}</Text></div>
      <div><button type="button" className="wc-focus-ring" disabled={disabled} aria-pressed={!standard} aria-label={t("3kiLZZ", { colorHex: rgbHex(color) })}
        data-empty={custom === defaultRoleColor} style={custom === defaultRoleColor ? undefined : { backgroundColor: rgbHex(custom) }} onClick={() => onChange(custom)}>{!standard && check}</button>
        <Text variant="body-xs/normal" aria-hidden>{t("2ArXy1")}</Text>
        {!disabled && <Popout renderPopout={({ closePopout }) => <CustomColor color={color} close={closePopout} onChange={pick} />}>
          <button type="button" className="creatorTierDropper wc-focus-ring" aria-label={t("Qp04hK")}>
            <EyeDropperIcon size="custom" width={14} height={14} color={contrast(custom)} /></button>
        </Popout>}</div>
    </div>
  </div>;
}

export function TierFlair({ panel: { guild }, draft, change, disabled }: TierFields) {
  const [choosing, setChoosing] = useState(false);
  const role = draft.listing && getRole(guild.id, draft.listing.role_id);
  const color = draft.color ?? role?.color ?? 0;
  const src = draft.icon ? draft.icon.icon ?? (draft.icon.unicode_emoji ? emojiImageURL(draft.icon.unicode_emoji) : undefined) : role && roleIconSource(role, 32);
  const choose = () => setChoosing(true);
  return <TierSection title={t("Ah+sQ9")} description={t("ixbWiB")}>
    <ControlField label={t("6OUqDa")} disabled={disabled}><TierColor color={color || defaultRoleColor}
      disabled={disabled} onChange={(value) => change({ color: value === defaultRoleColor ? 0 : Math.max(1, value) })} /></ControlField>
    <ControlField label={t("zn8/AX")} description={t("AqHUrU")} disabled={disabled}><div className="creatorTierIcon">
      <button type="button" className="wc-focus-ring" aria-label={t("mD1oGB")} disabled={disabled} onClick={choose}>
        {src ? <img src={src} width={24} height={24} alt="" /> : <ImagePlusIcon size="md" />}
        {src && !disabled && <span className="imageUploaderIcon" aria-hidden><ImageFileUpIcon size="custom" width={18} height={18} /></span>}
      </button>
      <Button variant="secondary" disabled={disabled} onClick={choose}>{t("mD1oGB")}</Button>
    </div></ControlField>
    <div className="creatorTierSamples" aria-hidden>{["light", "dark"].map((theme) => <RoleMessagePreview key={theme} className={`theme-${theme}`} guildId={guild.id} color={color} icon={src} />)}</div>
    {choosing && !disabled && <IconPicker guildId={guild.id} onChange={(icon) => change({ icon })} onClose={() => setChoosing(false)} />}
  </TierSection>;
}

function useMemberCount({ session, guild }: CreatorPanelProps, listing: RoleListing) {
  const [count, setCount] = useState<number | null>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!listing.archived) return;
    let mounted = true;
    setCount(undefined);
    void session.request<Record<string, number>>("GET", `/guilds/${guild.id}/roles/member-counts`).then((counts) => {
      if (mounted) setCount(counts[listing.role_id] ?? 0);
    }, () => { if (mounted) setCount(null); });
    return () => { mounted = false; };
  }, [guild.id, listing.archived, listing.role_id, session, attempt]);
  return { count, retry: () => retry(attempt + 1) };
}

export function TierAdvanced({ panel, listing, disabled, submit }: { panel: CreatorPanelProps; listing: RoleListing; disabled: boolean; submit(command: TierCommand): Promise<void> }) {
  const [confirm, setConfirm] = useState(false);
  const { count, retry } = useMemberCount(panel, listing);
  const { archived } = listing;
  const description = t(archived ? "Y4KjUN" : "5/Jeg2"), action = t(archived ? "GMtG6p" : "RL0wjm");
  const blocked = disabled || !!archived && count !== 0;
  return <TierSection title={t("7Si8Ul")}>
    {archived && count === null && <InlineNotice type="critical" role="alert" action={{ text: t("w3ND8L"), onClick: retry }}>{t("+gWbn7")}</InlineNotice>}
    <ControlField label={t(archived ? "2D14T0" : "MS/4U1")} description={description} disabled={disabled}><div className="creatorTierDanger">
      {archived && count != null && count > 0 && <Text variant="body-sm/normal"><em>{t("ABeonY", { listingMemberCount: count })}</em></Text>}
      <Button variant="danger" disabled={blocked} onClick={() => setConfirm(true)}>{action}</Button>
    </div></ControlField>
    {confirm && !blocked && <ConfirmModal title={t("8ZRTsv")} onClose={() => setConfirm(false)} variant="danger" confirmText={action} cancelText={t("ETE/oC")}
      onConfirm={() => { setConfirm(false); return submit(archived ? "delete" : "archive"); }}>{description}</ConfirmModal>}
  </TierSection>;
}
