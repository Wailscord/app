import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Avatar, Button, Heading, Modal, RadioGroup, Text, TextArea, TextInput, type SelectOption } from "@/components/common";
import { SearchableSelect } from "@/components/common/Select";
import { ChannelType, type Guild } from "@/discord/types";
import { t, tx } from "@/i18n";
import { guideAuthor, guideTarget, type GuideDraft, type GuideResource, type GuideTask } from "@/stores/actions/serverOnboardingGuide";
import { validGuideEmoji } from "@/stores/actions/serverOnboardingGuidePolicy";
import { useGuildChannels } from "@/stores/channel";
import { useAccess } from "@/stores/channelAccess";
import { getMembers, useMember, useMemberStore } from "@/stores/member";
import { getUser, useUser } from "@/stores/user";
import { displayAvatarURL } from "@/utils/cdn";
import { ChannelIcon } from "../ChannelIcon";
import { GuideThumbnailInput, guideThumbnail } from "./ServerOnboardingGuideMedia";

interface DialogProps {
  guild: Guild;
  value: GuideDraft;
  change(next: GuideDraft): void;
  close(): void;
}

function GuideDialog({ title, children, close, remove, save, busy = false }: {
  title: string; children: ReactNode; close(): void; remove?: () => void; save?: () => void; busy?: boolean;
}) {
  return <Modal title={title} onClose={close} dismissable={!busy} onClosing={() => { if (busy) return false; }} footer={<>
    {remove && <Button className="onboardGuideRemove" variant="critical-secondary" disabled={busy} onClick={remove}>{t("N86XcP")}</Button>}
    <Button variant="secondary" disabled={busy} onClick={close}>{t("ETE/oC")}</Button>
    <Button disabled={!save || busy} onClick={save}>{t("R3BPH+")}</Button>
  </>}><div className="onboardGuideForm">{children}</div></Modal>;
}

function Required({ children }: { children: ReactNode }) {
  return <Heading variant="heading-sm/semibold">{children} <span aria-hidden="true" className="onboardGuideRequired">*</span></Heading>;
}

export function GuideSignDialog({ guild, value, change, close }: DialogProps) {
  const [id, setId] = useState(value.welcome_message.author_ids[0] ?? "");
  const [message, setMessage] = useState(value.welcome_message.message);
  const author = useUser(id), member = useMember(guild.id, id);
  useMemberStore((s) => s.v);
  const valid = useAccess(() => guideAuthor(guild, id));
  const error = !message ? undefined : !valid ? message.length < 7 ? t("Lj831L", { minLength: 7 }) : t("4m7gtn") :
    message.length < 7 ? t("TJGHXt", { minLength: 7 }) : undefined;
  function options(query: string) {
    const result: SelectOption<string>[] = [], needle = query.toLowerCase();
    for (const entry of getMembers(guild.id)) {
      const user = getUser(entry.user_id);
      if (!user || !`${entry.nick ?? ""} ${user.username}`.toLowerCase().includes(needle) || !guideAuthor(guild, user.id)) continue;
      result.push({ value: user.id, label: <span className="onboardGuideOption">
        <Avatar aria-hidden size={20} src={displayAvatarURL(user, entry, guild.id, false, 20)} />{entry.nick ?? user.username}
      </span> });
    }
    return result;
  }
  return <GuideDialog title={t("UnLrit")} close={close} save={!message || error || message.length > 300 ? undefined : () => {
    if (guideAuthor(guild, id)) change({ ...value, welcome_message: { author_ids: [id], message } });
  }} remove={() => value.welcome_message.message || value.welcome_message.author_ids.length ?
    change({ ...value, welcome_message: { author_ids: [], message: "" } }) : close()}>
    <div><Required>{t("zNQfQy")}</Required>
      <Text variant="body-sm/normal">{t("mQHK2S")}</Text>
      <SearchableSelect label={t("zNQfQy")} value={id} text={valid ? member?.nick ?? author?.username ?? "" : ""}
        onClear={() => setId("")} options={options} onChange={setId} maxVisibleItems={5} />
    </div>
    <div><Heading variant="heading-sm/semibold">{t("SHQcv7")}</Heading>
      <Text variant="body-sm/normal">{tx("6biC4R", {})}</Text>
      <TextArea aria-label={t("SHQcv7")} value={message} onChange={setMessage} placeholder={t("kX/Sbx")} maxLength={300} showCharacterCount error={error} />
    </div>
  </GuideDialog>;
}

async function copyThumbnail(url: string) {
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d");
  if (!context) throw new Error(t("EaD/yr"));
  context.drawImage(image, 0, 0);
  return canvas.toDataURL("image/png");
}

function GuideChannelSelect({ guild, task, value, taken, choose }: {
  guild: Guild; task: boolean; value: string; taken(id: string): boolean; choose(id: string): void;
}) {
  const channels = useGuildChannels(guild.id);
  const label = t(task ? "jVDc5W" : "nPa4Ju");
  const eligible = task ? 0 : "resource";
  const channel = useAccess(() => guideTarget(guild.id, value, eligible));
  return <div>
    <Required>{label}</Required>
    <SearchableSelect label={label} value={value} text={channel?.name ?? ""} maxVisibleItems={6} onChange={choose} options={(query) => {
      const needle = query.toLowerCase().replace(/^#/, "");
      return channels.filter((item) => item.name?.toLowerCase().includes(needle) && !taken(item.id) && guideTarget(guild.id, item.id, eligible))
        .map((item) => ({ value: item.id, label: <span className="onboardGuideOption"><ChannelIcon channel={item} guild={guild} />{item.name}</span> }));
    }} />
    <Text variant="body-xs/medium" color="text-muted">{t(task ? "cypQPz" : "eNDtJK")}</Text>
    {!task && value && !channel && <Text variant="body-xs/normal" color="text-feedback-critical" role="alert">{t("kTdL8X")}</Text>}
  </div>;
}

export function GuideChannelDialog({ guild, value, task, index, change, close }: DialogProps & { task: boolean; index: number }) {
  const rows = task ? value.new_member_actions : value.resource_channels;
  const original: GuideResource | undefined = rows[index];
  const [row, setRow] = useState<GuideResource>(() => original ?? { channel_id: "", title: "", description: "" });
  const [action, setAction] = useState<0 | 1 | undefined>(task ? value.new_member_actions[index]?.action_type : undefined);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const active = useRef(true);
  useLayoutEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  const eligible = task ? 0 : "resource";
  const channel = useAccess(() => guideTarget(guild.id, row.channel_id, eligible));
  const canChat = useAccess(() => !!guideTarget(guild.id, row.channel_id, 1));
  const titleError = task && row.title.length > 0 && row.title.length < 7 ? t("iu6AGk", { minLength: 7 }) : undefined;
  const actionError = !row.channel_id ? undefined : !channel ? t(task ? "lD7FOX" : "kTdL8X") : action === 1 && !canChat ? t("fIF2Uy") : undefined;
  const emojiError = !validGuideEmoji(row.emoji, guild.emojis) ? t("wAkIZW") : undefined;
  const taken = (id: string) => rows.some((item, i) => i !== index && id === item.channel_id);
  const valid = !!channel && !taken(row.channel_id) && !actionError && !emojiError && !titleError && !!row.title &&
    (task ? action !== undefined && row.title.length <= 60 : row.title.length <= 30 && row.description.length <= 200);
  const select = <GuideChannelSelect guild={guild} task={task} value={row.channel_id} taken={taken} choose={(channel_id) => setRow({ ...row, channel_id })} />;
  const title = <div><Required>{t(task ? "j+fhOY" : "lFy+aW")}</Required>
    <TextInput value={row.title} onChange={(title) => setRow({ ...row, title })} aria-label={t(task ? "j+fhOY" : "lFy+aW")}
      placeholder={t(task ? "oN1Sm2" : "XKUimI")} maxLength={task ? 60 : 30} error={titleError} />
  </div>;
  const preview = row.icon && original ? { ...row, channel_id: original.channel_id } : row;
  async function save() {
    if (!valid || reading || !guideTarget(guild.id, row.channel_id, action ?? "resource")) return;
    let next = row;
    if (row.icon && row.channel_id !== original?.channel_id) {
      const url = guideThumbnail(preview, task);
      setReading(true);
      try {
        if (!url || !original || !guideTarget(guild.id, original.channel_id, eligible)) throw new Error(t("+ITMYX"));
        const pendingIcon = await copyThumbnail(url);
        if (!active.current) return;
        if (!guideTarget(guild.id, original.channel_id, eligible) || !guideTarget(guild.id, row.channel_id, action ?? "resource")) {
          throw new Error(t("+ITMYX"));
        }
        next = { ...row, icon: null, pendingIcon };
      } catch {
        setError(t("+ITMYX"));
        return;
      } finally { setReading(false); }
    }
    if (task && action !== undefined) {
      const item: GuideTask = { ...next, action_type: action };
      change({ ...value, new_member_actions: value.new_member_actions.toSpliced(index, 1, item) });
    } else change({ ...value, resource_channels: value.resource_channels.toSpliced(index, 1, next) });
  }
  return <GuideDialog title={t(task ? "ncTLSo" : "SNMXYt")} close={close} save={valid ? save : undefined} busy={reading}
    remove={original && (() => change(task ? { ...value, new_member_actions: value.new_member_actions.toSpliced(index, 1) } :
      { ...value, resource_channels: value.resource_channels.toSpliced(index, 1) }))}>
    {task ? title : select}
    {task ? select : title}
    {!task && <div><Heading variant="heading-sm/semibold">{t("CnkilH")}</Heading>
      <TextArea aria-label={t("CnkilH")} value={row.description} onChange={(description) => setRow({ ...row, description })}
        maxLength={200} placeholder={t("na0V4E")} showCharacterCount />
    </div>}
    <div>
      <GuideThumbnailInput guildId={guild.id} row={preview} task={task} reading={reading} setReading={setReading} change={(image, emoji) => {
        setError("");
        setRow((current) => ({ ...current, emoji, icon: null, pendingIcon: image ?? (original?.channel_id === current.channel_id ? null : undefined) }));
      }} />
      {(error || emojiError) && <Text variant="body-xs/normal" role="alert" color="text-feedback-critical">{error || emojiError}</Text>}
    </div>
    {task && <div><Required>{t("MIMVLa")}</Required>
      <RadioGroup aria-label={t("MIMVLa")} value={action === undefined ? null : String(action)} onChange={(id) => setAction(id === "0" ? 0 : 1)}
        options={[{ value: "0", label: t("jfieRw") }, { value: "1", disabled: !!channel && !canChat,
          label: t(channel?.type === ChannelType.GUILD_MEDIA ? "1EgDpA" : channel?.type === ChannelType.GUILD_FORUM ? "x5Di7M" : "R+dC4C") }]} />
      {actionError && <Text variant="body-xs/normal" color="text-feedback-critical" role="alert">{actionError}</Text>}
    </div>}
  </GuideDialog>;
}
