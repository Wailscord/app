import { useState, type ComponentType, type DragEvent, type KeyboardEvent } from "react";
import { Button, Modal, Popout, RadioGroup, Select, Text, TextArea, TextButton, TextInput } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import { ChannelType as C, type Channel, type Emoji } from "@/discord/types";
import { t } from "@/i18n";
import { DragIcon, ForumIcon, ImageIcon, PencilIcon, PlusSmallIcon, ReactionIcon, StageIcon, TextIcon, TrashIcon, VoiceNormalIcon } from "@/icons";
import { icon, type IconProps } from "@/icons/icon";
import { channelNameInput } from "@/stores/actions/channelName";
import { allChannelsRole, createTierChannel, tierChannels } from "@/stores/actions/serverCreatorTiers";
import { creationTypes } from "@/stores/actions/serverCreatorTiersPolicy";
import { getGuildChannels } from "@/stores/channel";
import { refreshed } from "@/stores/copyRefresh";
import { can } from "@/stores/permission";
import { Permissions as P } from "@/utils/permissions";
import { AccessoryEmoji } from "@/views/chat/accessories/emoji";
import { EmojiPicker } from "@/views/expression/EmojiPicker";
import { ChannelIcon } from "../ChannelIcon";
import { ControlField } from "./fields";
import type { TierFields } from "./ServerCreatorTiersFields";
import { TierEmoji } from "./ServerCreatorTiersEmoji";
import { TierImports } from "./ServerCreatorTiersImport";
import { AddRow, BenefitMark, benefitName, emojiCode } from "./TierRows";

function channelOption(channel: Channel) {
  return { value: channel.id, label: <span className="creatorTierInline"><ChannelIcon channel={channel} />{channel.name}</span> };
}

const channelTypes = [C.GUILD_TEXT, C.GUILD_VOICE, C.GUILD_STAGE_VOICE, C.GUILD_FORUM, C.GUILD_MEDIA];
const channelIcons: Record<number, ComponentType<IconProps>> = {
  [C.GUILD_TEXT]: TextIcon, [C.GUILD_VOICE]: VoiceNormalIcon, [C.GUILD_STAGE_VOICE]: StageIcon, [C.GUILD_FORUM]: ForumIcon, [C.GUILD_MEDIA]: ImageIcon,
};

function NewChannel({ panel, draft, disabled, run, choose, close }: TierFields & { choose(id: string): void; close(): void }) {
  const { guild } = panel;
  const [type, setType] = useState<C>(C.GUILD_TEXT);
  const [name, setName] = useState("");
  const [category, setCategory] = useState<string>();
  const [error, setError] = useState(false);
  const Icon = channelIcons[type];
  const options = creationTypes(guild).map((value) => ({ value: String(value), icon: channelIcons[value],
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
  return <Modal title={t("fUYU+j")} onClose={close} dismissable={!disabled} footerInput={<TextButton disabled={disabled} onClick={close}>{t("13/7kX")}</TextButton>}
    footer={<Button disabled={!name.trim()} submitting={disabled} onClick={save}>{t("R3BPH+")}</Button>}>
    <div className="creatorTierStack">
      {!!parents.length && <ControlField label={t("vHCZwr")}><Select value={category} fullWidth options={parents.map((c) => ({ value: c.id, label: c.name }))}
        onChange={setCategory} onClear={() => setCategory(undefined)} disabled={disabled} aria-label={t("vHCZwr")} placeholder={t("g/Rr2S")} /></ControlField>}
      <ControlField label={t("7ZcXG2")}><RadioGroup aria-label={t("7ZcXG2")} value={String(type)} options={options} disabled={disabled}
        onChange={(value) => setType(channelTypes.find((entry) => String(entry) === value) ?? type)} /></ControlField>
      <TextInput autoFocus prefix={<Icon size="sm" />} value={name} onChange={(value) => setName(channelNameInput(value, type))} maxLength={100} disabled={disabled}
        label={t("PVbHDl")} placeholder={t("bw/b8E")} error={error ? t("+gWbn7") : undefined} />
    </div>
  </Modal>;
}

const SelectChannelsIcon = icon(({ color, colorClass }) => <path fill={color} className={colorClass} d="M12 4.5C12 3.67 11.33 3 10.5 3C9.67 3 9 3.67 9 4.5V11V14L5.4 11.3C5.15 11.11 4.84 11 4.5 11C3.67 11 3 11.67 3 12.5C3 12.88 3.14 13.23 3.37 13.49L8.8 19.64C9.57 20.51 10.66 21 11.8 21H15.5C18.54 21 21 18.54 21 15.5C21 12.84 19.11 10.62 16.61 10.11L12 9V4.5Z" />);
const AllChannelsIcon = icon(({ color, colorClass }) => <path fill={color} className={colorClass} d="M22 9H10V7H22V9ZM22 12H2V14H22V12ZM22 17H2V19H22V17ZM9 5.41L7.59 4L4 7.59L2.41 6L1 7.41L4 10.41L9 5.41Z" />);

type Kind = "channels" | "perks";
interface BenefitProps extends TierFields { kind: Kind; channels: Channel[] }

function EditBenefit(props: BenefitProps & { index: number; close(): void }) {
  const { panel: { guild }, draft, change, disabled, kind, channels, index, close } = props;
  const items = draft[kind], item = items[index];
  const isChannel = kind === "channels";
  const [name, setName] = useState(item?.name ?? "");
  const [description, setDescription] = useState(item?.description ?? "");
  const [id, setId] = useState(item?.ref_id);
  const [creating, setCreating] = useState(false);
  const [emoji, setEmoji] = useState<Emoji>({ id: item?.emoji_id ?? null, name: item?.emoji_name ?? null });
  const selected = emoji.id ? guild.emojis.find((e) => e.id === emoji.id) : emoji.name ? emoji : undefined;
  const options = channels.filter((c) => !items.some((entry, i) => entry.ref_id === c.id && index !== i)).map(channelOption);
  if (item?.template) options.push(channelOption(item.template));
  const create = { value: "create", disabled: !can(P.MANAGE_CHANNELS, guild),
    label: <span className="creatorTierInline creatorTierNew"><PlusSmallIcon size="custom" width={20} height={20} />{t("d7YJMK")}</span> };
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
  if (creating) return <NewChannel {...props} close={() => setCreating(false)} choose={(id) => { setId(id); setCreating(false); }} />;
  return <Modal title={t("2qf9EI")} onClose={close} footer={<>
    <Button variant="secondary" onClick={close}>{t("ETE/oC")}</Button>
    {item && <Button variant="critical-secondary" icon={TrashIcon} disabled={disabled} onClick={() => apply(true)}>{t("oyYWHE")}</Button>}
    <Button disabled={disabled || !valid} onClick={() => apply()}>{item ? t("R3BPH+") : t("OYkgVk")}</Button>
  </>}>
    <div className="creatorTierStack">
      {isChannel ? <>
        <InlineNotice type="warning">{t("xunxCo")}</InlineNotice>
        <ControlField label={t("GK18KJ")}><Select value={id} disabled={disabled} fullWidth maxVisibleItems={6} aria-label={t("GK18KJ")}
          placeholder={t("r2ptsz")} onChange={(value) => value === "create" ? setCreating(true) : setId(value)} options={[create, ...options]} /></ControlField>
      </> : <TextArea autoFocus rows={1} label={t("NPOJrU")} value={name} placeholder={t("NPOJrU")} disabled={disabled} onChange={setName} />}
      <TextArea rows={1} autosize label={t("1Ts7QP")} value={description} disabled={disabled} placeholder={isChannel ? t("J8O1Lp") : t("ucP4Tt")} onChange={setDescription} />
      <ControlField label={t("sMOuuS")} error={emoji.id && !selected ? t("61wfmh") : undefined}>
        <Popout position="top" animation="none" renderPopout={({ closePopout }) => <EmojiPicker guildId={guild.id} channelId={null} relatedEmoji
          onClose={closePopout} onSelect={(picked) => { if (!disabled) setEmoji({ id: picked.id ?? null, name: picked.name }); }} />}>
          <button type="button" className="creatorTierEmoji wc-focus-ring" aria-label={t("sMOuuS")} disabled={disabled}>
            {selected ? <><AccessoryEmoji emoji={selected} size={22} /><Text tag="span" variant="body-md/normal">{emojiCode(selected)}</Text></> : <ReactionIcon size="custom" width={22} height={22} />}
          </button>
        </Popout>
      </ControlField>
    </div>
  </Modal>;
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
  function over(event: DragEvent<HTMLDivElement>, index: number) {
    if (drag == null) return;
    event.preventDefault();
    const box = event.currentTarget.getBoundingClientRect(), below = event.clientY - box.top > box.height / 2;
    if (drag === index || (drag < index ? !below : below)) return;
    move(drag, index);
    setDrag(index);
  }
  function key(event: KeyboardEvent, index: number) {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    move(index, index + (event.key === "ArrowUp" ? -1 : 1));
  }
  return <>
    {items.length > 0 && <div className="creatorTierRows" data-dragging={drag != null}>
      {items.map((benefit, index) => <div key={index} className="creatorTierBenefit" data-dragged={drag === index} data-disabled={disabled} onDragOver={(event) => over(event, index)}>
        <div className="creatorTierMark"><BenefitMark benefit={benefit} size={24} />
          {!disabled && <div className="creatorTierHandle wc-focus-ring" role="button" tabIndex={0} aria-label={`${benefitName(benefit)}, ${t("wk5iO4")}`} draggable
            onKeyDown={(event) => key(event, index)} onDragEnd={() => setDrag(undefined)}
            onDragStart={(event) => { setDrag(index); event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", String(index)); }}><DragIcon size="custom" width={24} height={24} /></div>}</div>
        <div className="creatorTierText"><Text variant="body-md/semibold" color="text-strong">{benefitName(benefit)}</Text>
          <Text variant="body-sm/normal" color="interactive-text-default">{benefit.description}</Text></div>
        {!disabled && <button type="button" className="creatorTierEdit wc-focus-ring" aria-label={t("Eoo8h6")} onClick={() => setEditing(index)}>
          <PencilIcon size="custom" width={24} height={24} /></button>}
      </div>)}
    </div>}
    <AddRow disabled={disabled} onClick={() => setEditing(items.length)}>{t(kind === "channels" ? "PLSCUg" : "6dwqo0")}</AddRow>
    {editing != null && <EditBenefit {...props} index={editing} close={() => setEditing(undefined)} />}
  </>;
}

export default function ServerCreatorTiersBenefits(props: TierFields) {
  const { panel: { guild }, draft, change, disabled } = props;
  const channels = tierChannels(guild.id);
  return <>
    <TierImports {...props} channels={channels} />
    <ControlField label={t(refreshed("S2kKzP", "r4yL64"))} description={t("5a4AxV")} disabled={disabled}><div className="creatorTierGroup">
      {!allChannelsRole(guild.id, guild.id) && <RadioGroup disabled={disabled} aria-label={t("S2kKzP")} value={draft.allChannels ? "all" : "some"}
        options={[{ value: "some", label: t("vs2T+B"), icon: SelectChannelsIcon }, { value: "all", label: t("l4Tr7X"), icon: AllChannelsIcon }]}
        onChange={(value) => change({ allChannels: value === "all" })} />}
      <List {...props} channels={channels} kind="channels" />
    </div></ControlField>
    <ControlField label={t(refreshed("RdwKw7", "PX5Eft"))} description={t("zAww7V")} disabled={disabled}><div className="creatorTierGroup">
      <List {...props} channels={channels} kind="perks" /></div></ControlField>
    <TierEmoji {...props} />
  </>;
}
