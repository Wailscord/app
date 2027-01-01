import { useState, type ReactNode } from "react";
import { Button, Heading, Modal, Text } from "@/components/common";
import type { Channel, Role } from "@/discord/types";
import { t, tx } from "@/i18n";
import { ChannelListPlusIcon, ChevronSmallRightIcon, ShieldUserIcon } from "@/icons";
import { importChannels, tierTarget } from "@/stores/actions/serverCreatorTiers";
import { activeTier, sameBenefit, type Benefit } from "@/stores/actions/serverCreatorTiersPolicy";
import { getChannel } from "@/stores/channel";
import { getSortedRoles } from "@/stores/guild";
import { storeAssetURL } from "@/utils/cdn";
import { rgbHex } from "@/utils/profileColors";
import { roleIconSource } from "@/utils/roleIcon";
import type { RoleListing } from "@/views/roleSubscriptions/data";
import { channelTypeIcon } from "../ChannelIcon";
import { ControlField } from "./fields";
import type { TierFields } from "./ServerCreatorTiersFields";
import { BenefitMark, benefitName, CheckRow } from "./TierRows";

type ImportSource = { role: Role; items: Benefit[] } | { listing: RoleListing; items: Benefit[] };

function RowIcon({ benefit, role }: { benefit: Benefit; role: boolean }) {
  const channel = role && getChannel(benefit.ref_id);
  if (!channel) return <BenefitMark benefit={benefit} size={24} />;
  const Icon = channelTypeIcon(channel);
  return <Icon size="md" />;
}

function Group({ title, all, items, isLocked, selected, disabled, role, toggle }: {
  title?: ReactNode; all: string; items: Benefit[]; selected: Set<Benefit>; disabled: boolean; role: boolean;
  isLocked(benefit: Benefit): boolean; toggle(items: Benefit[], include: boolean): void;
}) {
  const free = items.filter((item) => !isLocked(item));
  return <section className="creatorTierGroup">
    {title && <Heading level={3} variant="heading-sm/semibold" color="text-strong">{title}</Heading>}
    {free.length > 1 && <div className="creatorTierRows"><CheckRow icon={<ChannelListPlusIcon size="md" />} checked={free.every((item) => selected.has(item))} disabled={disabled}
      onChange={(on) => toggle(free, on)}><Text variant="body-md/normal" color="text-strong">{all}</Text></CheckRow></div>}
    <div className="creatorTierRows">{items.map((item, index) => <CheckRow key={index} icon={<RowIcon benefit={item} role={role} />} checked={selected.has(item)}
      disabled={disabled || isLocked(item)} onChange={(on) => toggle([item], on)}>
      <Text variant={role ? "body-md/normal" : "body-md/semibold"} color="text-strong">{role ? getChannel(item.ref_id)?.name : benefitName(item)}</Text>
      {!role && <Text variant="body-sm/normal" color="interactive-text-default">{item.description}</Text>}
    </CheckRow>)}</div>
  </section>;
}

function ImportBenefits({ draft, change, disabled, source, back, close }: TierFields & { source: ImportSource; back(): void; close(): void }) {
  const role = "role" in source;
  const channels = source.items.filter((item) => item.ref_type === 1), perks = source.items.filter((item) => item.ref_type === 2);
  const [selected, setSelected] = useState(() => new Set(source.items));
  const duplicate = (b: Benefit) => b.ref_type === 1 ? draft.channels.some((c) => c.ref_id === b.ref_id) : draft.perks.some((p) => sameBenefit(b, p));
  const additions = source.items.filter((b) => selected.has(b) && !duplicate(b));
  function toggle(items: Benefit[], include: boolean) {
    const next = new Set(selected);
    for (const item of items) if (include) next.add(item); else next.delete(item);
    setSelected(next);
  }
  function submit() {
    if (disabled) return;
    if (additions.length) change({ channels: draft.channels.concat(additions.filter((b) => b.ref_type === 1)), perks: draft.perks.concat(additions.filter((b) => b.ref_type === 2)) });
    close();
  }
  const shared = { selected, disabled, role, toggle, isLocked: (item: Benefit) => !role && duplicate(item) };
  return <Modal onClose={close} title={role ? tx("iuPodG", { roleName: source.role.name }) : t("7zpiYL", { tierName: source.listing.name })}
    footer={<><Button variant="secondary" onClick={back}>{t("ETE/oC")}</Button><Button disabled={disabled || !role && !selected.size} onClick={submit}>
      {t(role ? "1j8Sow" : "27a21y")}</Button></>}>
    <div className="creatorTierStack">
      {!source.items.length && <Text variant="body-md/normal">{t("I+16xv")}</Text>}
      {channels.length > 0 && <Group {...shared} title={role ? undefined : t("S2kKzP")} all={t("5Q/fLO")} items={channels} />}
      {perks.length > 0 && <Group {...shared} title={t("RdwKw7")} all={t("aJPLVE")} items={perks} />}
    </div>
  </Modal>;
}

function RoleMark({ role }: { role: Role }) {
  const src = roleIconSource(role, 24);
  return src ? <img src={src} width={24} height={24} alt="" /> : <ShieldUserIcon size="custom" width={23} height={23} color={role.color ? rgbHex(role.color) : "var(--role-default)"} />;
}

function RoleList({ roles, disabled, choose, close }: { roles: { role: Role; items: Benefit[] }[]; disabled: boolean; choose(entry: ImportSource): void; close(): void }) {
  return <Modal title={t("3JrZ/P")} onClose={close}>
    {roles.length ? <div className="creatorTierRows">{roles.map((entry) => <button key={entry.role.id} className="creatorTierChoice wc-focus-ring" type="button" disabled={disabled} onClick={() => choose(entry)}>
      <RoleMark role={entry.role} />
      <span className="creatorTierText"><Text variant="body-md/normal" color="text-strong">{entry.role.name}</Text><Text variant="body-sm/normal" color="text-default">{t("2KzH89", { num: entry.items.length })}</Text></span>
      <ChevronSmallRightIcon size="md" />
    </button>)}</div> : <Text variant="body-md/normal">{t("u09gKk")}</Text>}
  </Modal>;
}

export function TierImports(props: TierFields & { channels: Channel[] }) {
  const { panel: { guild, groups }, draft, disabled, channels } = props;
  const [modal, setModal] = useState<ImportSource | "role">();
  const listings = groups[0]?.subscription_listings.filter((item) => item.id !== draft.listing?.id && activeTier(item)) ?? [];
  const roles = modal === "role" ? getSortedRoles(guild.id).flatMap((role) => {
    const items = importChannels(guild, role, channels).map((c): Benefit => ({ ref_type: 1, ref_id: c.id, name: "", description: "", sourceRole: role.id }));
    return items.length ? [{ role, items }] : [];
  }) : [];
  const close = () => setModal(undefined);
  return <ControlField label={t("DFlDaE")} description={t("kHalVA")} disabled={disabled}><div className="creatorTierGroup">
    {listings.length > 0 && <div className="creatorTierRows">{listings.map((listing) => {
      const { benefits } = listing.role_benefits;
      return <div className="creatorTierImport" key={listing.id}>
        {listing.image_asset && <img src={storeAssetURL(listing.application_id, listing.image_asset.id, 512)} width={40} height={40} alt="" />}
        <div className="creatorTierText"><Text variant="body-md/semibold" color="text-strong">{listing.name}</Text>
          <Text variant="body-sm/normal" color="text-default">{t("QMj+In", { channels: benefits.filter((b) => b.ref_type === 1).length,
            benefits: benefits.filter((b) => b.ref_type === 2).length })}</Text></div>
        <Button variant="secondary" disabled={disabled || !tierTarget(guild, listing)}
          onClick={() => setModal({ listing, items: benefits.map((item) => ({ ...item, sourceListing: listing.id })) })}>{t("90bIv9")}</Button>
      </div>;
    })}</div>}
    <div className="creatorTierRows"><button type="button" className="creatorTierChoice wc-focus-ring" disabled={disabled} onClick={() => setModal("role")}>
      <ShieldUserIcon size="custom" width={23} height={23} /><Text tag="span" className="creatorTierText" variant="body-md/normal" color="text-strong">{t("xK9pBC")}</Text><ChevronSmallRightIcon size="md" /></button></div>
  </div>
    {modal === "role" ? <RoleList roles={roles} disabled={disabled} choose={setModal} close={close} /> :
      modal && <ImportBenefits {...props} source={modal} back={"role" in modal ? () => setModal("role") : close} close={close} />}
  </ControlField>;
}
