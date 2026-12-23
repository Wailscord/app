import { useState } from "react";
import { Button, Checkbox, ConfirmModal, FormItem, Modal, Popout, RadioGroup, Select, Text, TextArea, TextInput } from "@/components/common";
import { ChannelType as C, type Channel, type Emoji, type Role } from "@/discord/types";
import { t, tx } from "@/i18n";
import { ChevronSmallDownIcon, ChevronSmallUpIcon, CirclePlusIcon, PencilIcon, ReactionIcon, ShieldUserIcon, TrashIcon } from "@/icons";
import { subscriberEmojis } from "@/stores/actions/serverCreatorEmoji";
import { allChannelsRole, createTierChannel, importChannels, tierChannels, tierTarget } from "@/stores/actions/serverCreatorTiers";
import { SUBSCRIBER_EMOJI_LIMIT } from "@/stores/actions/serverCreatorEmojiPolicy";
import { activeTier, creationTypes, sameBenefit, type Benefit } from "@/stores/actions/serverCreatorTiersPolicy";
import { getChannel, getGuildChannels } from "@/stores/channel";
import { refreshed } from "@/stores/copyRefresh";
import { getSortedRoles } from "@/stores/guild";
import { can } from "@/stores/permission";
import { storeAssetURL } from "@/utils/cdn";
import { Permissions as P } from "@/utils/permissions";
import { AccessoryEmoji } from "@/views/chat/accessories/emoji";
import { EmojiPicker } from "@/views/expression/EmojiPicker";
import type { RoleListing } from "@/views/roleSubscriptions/data";
import { ChannelIcon } from "../ChannelIcon";
import type { TierFields } from "./ServerCreatorTiers";

function channelOption(channel: Channel) {
  return { value: channel.id, label: <span className="creatorTierInline"><ChannelIcon channel={channel} />{channel.name}</span> };
}

function NewChannel({ panel, draft, disabled, run, choose, close }: TierFields & { choose(id: string): void; close(): void }) {
  const { guild } = panel;
  const [type, setType] = useState<number>(C.GUILD_TEXT);
  const [name, setName] = useState("");
  const [category, setCategory] = useState<string>();
  const [error, setError] = useState(false);
  const options = creationTypes(guild).map((value) => ({ value: String(value),
    label: value === C.GUILD_TEXT ? t("pnuRXC") : value === C.GUILD_VOICE ? t("Sx55Oh") : value === C.GUILD_STAGE_VOICE ? t("pNWst0") :
      value === C.GUILD_FORUM ? t("eAVID5") : t("6x6fVg"),
    description: value === C.GUILD_TEXT ? t("Hf5Lb+") : value === C.GUILD_VOICE ? t("pqfkoF") : value === C.GUILD_STAGE_VOICE ? t("VPAwgo") :
      value === C.GUILD_FORUM ? t("iZ5pgg") : t("JyCrwS"),
  }));
  const parents = getGuildChannels(guild.id).filter((channel) => channel.type === C.GUILD_CATEGORY && can(P.MANAGE_CHANNELS | P.MANAGE_ROLES | P.VIEW_CHANNEL, channel));
  function save() {
    void run(async () => {
      setError(false);
      try { choose(await createTierChannel(panel, draft, name, type, category)); }
      catch { setError(true); }
    });
  }
  return <Modal title={t("fUYU+j")} onClose={close} dismissable={!disabled} footer={<>
    <Button variant="secondary" disabled={disabled} onClick={close}>{t("13/7kX")}</Button>
    <Button disabled={disabled || !name.trim()} onClick={save}>{t("R3BPH+")}</Button></>}>
    <div className="creatorTierStack">
      {!!parents.length && <FormItem title={t("vHCZwr")}><Select value={category} fullWidth options={parents.map((c) => ({ value: c.id, label: c.name }))}
        onChange={setCategory} onClear={() => setCategory(undefined)} disabled={disabled} aria-label={t("vHCZwr")} placeholder={t("g/Rr2S")} /></FormItem>}
      <FormItem title={t("7ZcXG2")}><RadioGroup aria-label={t("7ZcXG2")} value={String(type)} options={options} disabled={disabled}
        onChange={(value) => setType(Number(value))} /></FormItem>
      <TextInput value={name} onChange={setName} maxLength={100} disabled={disabled} required label={t("PVbHDl")} placeholder={t("bw/b8E")} />
      {error && <Text variant="body-sm/normal" role="alert" color="text-feedback-critical">{t("+gWbn7")}</Text>}
    </div>
  </Modal>;
}

type Kind = "channels" | "perks";
interface BenefitProps extends TierFields { kind: Kind; channels: Channel[] }

function EditBenefit(props: BenefitProps & { index: number; close(): void }) {
  const { panel: { guild }, draft, change, disabled, kind, channels, index, close } = props;
  const items = draft[kind], item = items[index];
  const isChannel = kind === "channels";
  const [name, setName] = useState(item?.name ?? "");
  const [description, setDescription] = useState(item?.description ?? "");
  const [id, setId] = useState(item?.ref_id);
  const [create, setCreate] = useState(false);
  const [emoji, setEmoji] = useState<Emoji>({ id: item?.emoji_id ?? null, name: item?.emoji_name ?? null });
  const selected = emoji.id ? guild.emojis.find((e) => e.id === emoji.id) : emoji.name ? emoji : undefined;
  const options = channels.filter((c) => !items.some((entry, i) => entry.ref_id === c.id && index !== i)).map(channelOption);
  if (item?.template) options.push(channelOption(item.template));
  const valid = description.trim() && selected && (isChannel ? options.some((option) => option.value === id) : name.trim());
  function apply(remove = false) {
    if (disabled || !remove && !valid) return;
    const next = items.slice();
    if (remove) next.splice(index, 1);
    else next[index] = { ...isChannel && item?.ref_id === id ? item : {}, name: isChannel ? "" : name.trim(), description: description.trim(),
      ref_type: isChannel ? 1 : 2, ref_id: isChannel ? id : undefined, emoji_id: selected?.id ?? undefined, emoji_name: selected?.name ?? undefined };
    change({ [kind]: next });
    close();
  }
  if (create) return <NewChannel {...props} close={() => setCreate(false)} choose={(id) => { setId(id); setCreate(false); }} />;
  return <Modal title={t("2qf9EI")} onClose={close} footer={<>
    <Button variant="secondary" onClick={close}>{t("ETE/oC")}</Button>
    {item && <Button variant="critical-secondary" icon={TrashIcon} disabled={disabled} onClick={() => apply(true)}>{t("oyYWHE")}</Button>}
    <Button disabled={disabled || !valid} onClick={() => apply()}>{item ? t("R3BPH+") : t("OYkgVk")}</Button>
  </>}>
    <div className="creatorTierStack">
      {isChannel ? <>
        <Text className="creatorTierNotice" variant="body-sm/normal">{t("xunxCo")}</Text>
        <FormItem title={t("GK18KJ")} required><Select value={id} disabled={disabled} fullWidth maxVisibleItems={6}
          aria-label={t("GK18KJ")} placeholder={t("r2ptsz")} onChange={(value) => value === "create" ? setCreate(true) : setId(value)}
          options={[{ value: "create", label: t("d7YJMK"), disabled: !can(P.MANAGE_CHANNELS, guild) }, ...options]} /></FormItem>
      </> : <TextInput autoFocus required label={t("NPOJrU")} value={name} placeholder={t("NPOJrU")} disabled={disabled} onChange={setName} />}
      <TextArea rows={2} label={t("1Ts7QP")} value={description} disabled={disabled} required placeholder={isChannel ? t("J8O1Lp") : t("ucP4Tt")} onChange={setDescription} />
      <FormItem title={t("sMOuuS")} required error={emoji.id && !selected ? t("61wfmh") : undefined}>
        <Popout position="bottom" renderPopout={({ closePopout }) => <EmojiPicker guildId={guild.id} channelId={null} relatedEmoji
          onClose={closePopout} onSelect={(picked) => { if (!disabled) setEmoji({ id: picked.id ?? null, name: picked.name }); }} />}>
          <button type="button" className="creatorTierEmoji wc-focus-ring" aria-label={t("sMOuuS")} disabled={disabled}>
            {selected ? <AccessoryEmoji emoji={selected} size={24} /> : <ReactionIcon size="md" />}
          </button>
        </Popout>
      </FormItem>
    </div>
  </Modal>;
}

function benefitName(benefit: Benefit) {
  if (benefit.ref_type === 2) return benefit.name;
  const channel = benefit.template ?? getChannel(benefit.ref_id);
  if (!channel) return `[${t("bz1PZX")}]`;
  const channelName = channel.name ?? "";
  if (channel.type === C.GUILD_VOICE) return t("bkpadO", { channelName });
  if (channel.type === C.GUILD_STAGE_VOICE) return t("TPPk2T", { channelName });
  return `#${channelName}`;
}

function List(props: BenefitProps) {
  const { kind, draft, disabled, change } = props;
  const [editing, setEditing] = useState<number>();
  const [drag, setDrag] = useState<number>();
  const items = draft[kind];
  function move(from: number, to: number) {
    if (disabled || from === to || to < 0 || to >= items.length) return;
    const next = items.slice();
    next.splice(to, 0, ...next.splice(from, 1));
    change({ [kind]: next });
  }
  return <div className="creatorTierBenefits">
    {items.map((benefit, index) => <div key={index} className="creatorTierBenefit" draggable={!disabled}
      onDragStart={(event) => { setDrag(index); event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", String(index)); }}
      onDragOver={(event) => { if (drag != null) event.preventDefault(); }} onDragEnd={() => setDrag(undefined)}
      onDrop={(event) => { if (drag != null) { event.preventDefault(); move(drag, index); setDrag(undefined); } }}>
      {(benefit.emoji_id || benefit.emoji_name) && <AccessoryEmoji emoji={{ id: benefit.emoji_id ?? null, name: benefit.emoji_name ?? null }} size={24} />}
      <div className="creatorTierLabel"><Text variant="body-sm/medium">{benefitName(benefit)}</Text>
        <Text variant="body-xs/normal" color="text-subtle">{benefit.description}</Text></div>
      <div className="creatorTierInline">
        <Button size="tiny" variant="icon-only" icon={ChevronSmallUpIcon} aria-label={t("yiH+Tx")} disabled={disabled || index === 0} onClick={() => move(index, index - 1)} />
        <Button size="tiny" variant="icon-only" icon={ChevronSmallDownIcon} aria-label={t("+V6oLI")} disabled={disabled || index === items.length - 1} onClick={() => move(index, index + 1)} />
        <Button size="tiny" variant="icon-only" icon={PencilIcon} aria-label={t("Eoo8h6")} disabled={disabled} onClick={() => setEditing(index)} />
      </div>
    </div>)}
    <button className="creatorTierAdd wc-focus-ring" type="button" disabled={disabled} onClick={() => setEditing(items.length)}>
      <CirclePlusIcon size="xs" />{kind === "channels" ? t("PLSCUg") : t("6dwqo0")}</button>
    {editing != null && <EditBenefit {...props} index={editing} close={() => setEditing(undefined)} />}
  </div>;
}

type ImportSource = { role: Role; items: Benefit[] } | { listing: RoleListing; items: Benefit[] };
function ImportBenefits({ draft, change, disabled, source, close }: TierFields & { source: ImportSource; close(): void }) {
  const groups = [{ label: t("S2kKzP"), toggle: t("5Q/fLO"), items: source.items.filter((b) => b.ref_type === 1) },
    { label: t("RdwKw7"), toggle: t("aJPLVE"), items: source.items.filter((b) => b.ref_type === 2) }];
  const [selected, setSelected] = useState(() => new Set(source.items));
  const duplicate = (b: Benefit) => b.ref_type === 1 ? draft.channels.some((c) => c.ref_id === b.ref_id) : draft.perks.some((p) => sameBenefit(b, p));
  const additions = source.items.filter((b) => selected.has(b) && !duplicate(b));
  function toggle(items: Benefit[], include: boolean) {
    const next = new Set(selected);
    for (const item of items) if (!duplicate(item)) { if (include) next.add(item); else next.delete(item); }
    setSelected(next);
  }
  function submit() {
    if (!disabled && additions.length) {
      change({ channels: draft.channels.concat(additions.filter((b) => b.ref_type === 1)), perks: draft.perks.concat(additions.filter((b) => b.ref_type === 2)) });
      close();
    }
  }
  return <Modal onClose={close} title={"role" in source ? tx("iuPodG", { roleName: source.role.name }) : t("7zpiYL", { tierName: source.listing.name })}
    footer={<><Button variant="secondary" onClick={close}>{t("ETE/oC")}</Button><Button disabled={disabled || !additions.length} onClick={submit}>
      {"role" in source ? t("1j8Sow") : t("27a21y")}</Button></>}>
    <div className="creatorTierStack">
      {!source.items.length && <Text>{t("I+16xv")}</Text>}
      {groups.map(({ label, toggle: selectAll, items }) => items.length ? <div className="creatorTierBenefits" key={label}>
        <Text variant="body-sm/semibold">{label}</Text>
        {items.length > 1 && <Checkbox checked={items.every((b) => selected.has(b))} disabled={disabled || items.every(duplicate)}
          onChange={(on) => toggle(items, on)}>{selectAll}</Checkbox>}
        {items.map((item, index) => <Checkbox key={index} description={item.description} checked={selected.has(item)}
          disabled={disabled || duplicate(item)} onChange={(on) => toggle([item], on)}>{benefitName(item)}</Checkbox>)}
      </div> : null)}
    </div>
  </Modal>;
}

function Imports(props: TierFields & { channels: Channel[] }) {
  const { panel: { guild, groups }, draft, disabled, channels } = props;
  const [modal, setModal] = useState<ImportSource | "role">();
  const listings = groups[0]?.subscription_listings.filter((item) => item.id !== draft.listing?.id && activeTier(item)) ?? [];
  const roles = modal === "role" ? getSortedRoles(guild.id).flatMap((role) => {
    const items = importChannels(guild, role, channels).map((c): Benefit => ({ ref_type: 1, ref_id: c.id, name: "", description: "", sourceRole: role.id }));
    return items.length ? [{ role, items }] : [];
  }) : [];
  return <FormItem title={t("DFlDaE")} description={t("kHalVA")}>
    <div className="creatorTierBenefits">
      {listings.map((listing) => {
        const benefits = listing.role_benefits.benefits;
        return <div className="creatorTierBenefit" key={listing.id}>
          {listing.image_asset && <img className="creatorTierPicture" src={storeAssetURL(listing.application_id, listing.image_asset.id, 128)} alt="" />}
          <div className="creatorTierLabel"><Text variant="body-md/normal">{listing.name}</Text>
            <Text variant="body-sm/normal" color="text-subtle">{t("QMj+In", { channels: benefits.filter((b) => b.ref_type === 1).length,
              benefits: benefits.filter((b) => b.ref_type === 2).length })}</Text></div>
          <Button variant="secondary" size="small" disabled={disabled || !tierTarget(guild, listing)}
            onClick={() => setModal({ listing, items: benefits.map((item) => ({ ...item, sourceListing: listing.id })) })}>{t("90bIv9")}</Button>
        </div>;
      })}
      <button type="button" className="creatorTierChoice wc-focus-ring" disabled={disabled} onClick={() => setModal("role")}>
        <ShieldUserIcon size="md" />{t("xK9pBC")}</button>
    </div>
    {modal === "role" ? <Modal title={t("3JrZ/P")} onClose={() => setModal(undefined)}>
      <div className="creatorTierBenefits">
        {!roles.length && <Text variant="body-md/normal">{t("u09gKk")}</Text>}
        {roles.map((entry) => <button key={entry.role.id} className="creatorTierChoice wc-focus-ring" type="button" disabled={disabled} onClick={() => setModal(entry)}>
          <ShieldUserIcon size="md" />{entry.role.name}<Text variant="body-sm/normal">{t("2KzH89", { num: entry.items.length })}</Text>
        </button>)}
      </div>
    </Modal> : modal && <ImportBenefits {...props} source={modal} close={() => setModal(undefined)} />}
  </FormItem>;
}

function PremiumEmoji({ panel: { guild, manageEmoji }, draft, disabled, change }: TierFields) {
  const roleId = draft.listing?.role_id;
  const emojis = subscriberEmojis(guild);
  const [selected, setSelected] = useState<Set<string>>();
  const [deleting, setDeleting] = useState<Emoji & { id: string }>();
  const inTier = (emoji: Emoji & { id: string }) => draft.emojiChanges.get(emoji.id)?.add ?? (!!roleId && emoji.roles?.includes(roleId));
  const active = emojis.filter(inTier);
  function toggle(items: (Emoji & { id: string })[], add: boolean) {
    if (disabled) return;
    const changes = new Map(draft.emojiChanges);
    for (const emoji of items) {
      if (changes.has(emoji.id)) changes.delete(emoji.id);
      else changes.set(emoji.id, { emoji, add });
    }
    change({ emojiChanges: changes });
    setSelected(undefined);
  }
  const manage = () => { setSelected(undefined); manageEmoji?.(); };
  return <FormItem title={t("D0qeO+")} description={t("zuwely", { premiumEmojiMaximum: SUBSCRIBER_EMOJI_LIMIT })}>
    <div className="creatorTierBenefits">
      {active.map((item) => <div key={item.id} className="creatorTierBenefit"><AccessoryEmoji emoji={item} size={24} />
        <Text className="creatorTierLabel" variant="body-md/medium">{item.name}</Text>
        <Button variant="icon-only" icon={TrashIcon} size="small" aria-label={t("dVS92c")} disabled={disabled} onClick={() => {
          if (item.roles?.length === 1 && item.roles[0] === roleId) setDeleting(item);
          else toggle([item], false);
        }} /></div>)}
      <button className="creatorTierAdd wc-focus-ring" type="button" disabled={disabled || active.length >= SUBSCRIBER_EMOJI_LIMIT}
        onClick={() => setSelected(new Set())}><CirclePlusIcon size="xs" />{t("ouOOVy")}</button>
      {manageEmoji && <button className="creatorTierLink wc-focus-ring" type="button" disabled={disabled} onClick={manage}>{t("sEkgBk")}</button>}
    </div>
    {deleting && !disabled && <ConfirmModal title={t("u/2TkU")} confirmText={t("dO8DLI")} variant="danger" onClose={() => setDeleting(undefined)}
      onConfirm={() => toggle([deleting], false)}>{t("9sgGbL")}</ConfirmModal>}
    {selected && <Modal title={t("xC6tUv")} onClose={() => setSelected(undefined)} footer={<>
      <Button variant="secondary" onClick={() => setSelected(undefined)}>{t("ETE/oC")}</Button>
      <Button disabled={disabled || !selected.size || selected.size + active.length > SUBSCRIBER_EMOJI_LIMIT}
        onClick={() => toggle(emojis.filter((e) => selected.has(e.id)), true)}>{t("pX74jh", { totalEmoji: selected.size })}</Button>
    </>}><div className="creatorTierStack">
      <Text variant="body-sm/normal">{tx("OnK+C1", { $link: (children, key) => <button key={key} type="button" className="creatorTierLink"
        onClick={manage} disabled={disabled || !manageEmoji}>{children}</button> })}</Text>
      {emojis.filter((emoji) => !inTier(emoji)).map((emoji) => <Checkbox key={emoji.id} checked={selected.has(emoji.id)} disabled={disabled}
        onChange={(on) => { const next = new Set(selected); if (on) next.add(emoji.id); else next.delete(emoji.id); setSelected(next); }}>
        <span className="creatorTierInline"><AccessoryEmoji emoji={emoji} size={24} />{emoji.name}</span></Checkbox>)}
    </div></Modal>}
  </FormItem>;
}

export default function ServerCreatorTiersBenefits(props: TierFields) {
  const { panel: { guild }, draft, change, disabled } = props;
  const channels = tierChannels(guild.id);
  return <>
    <Imports {...props} channels={channels} />
    <FormItem title={t(refreshed("S2kKzP", "r4yL64"))} description={t("5a4AxV")}>
      {!allChannelsRole(guild.id, guild.id) && <RadioGroup disabled={disabled} aria-label={t("S2kKzP")} value={draft.allChannels ? "all" : "some"}
        options={[{ value: "some", label: t("vs2T+B") }, { value: "all", label: t("l4Tr7X") }]} onChange={(value) => change({ allChannels: value === "all" })} />}
      <List {...props} channels={channels} kind="channels" />
    </FormItem>
    <FormItem title={t(refreshed("RdwKw7", "PX5Eft"))} description={t("zAww7V")}><List {...props} channels={channels} kind="perks" /></FormItem>
    <PremiumEmoji {...props} />
  </>;
}
