import { useState } from "react";
import { Button, Checkbox, Modal, Text, TextButton, TextInput, Tooltip } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import type { Channel, Role } from "@/discord/types";
import { t, tx } from "@/i18n";
import { getChannel, getSortedRoles } from "@/stores";
import { changeForumTag } from "@/stores/actions/forumTags";
import { saveOverwrite, type OverwriteDraft } from "@/stores/actions/overwrites";
import { saveChannel } from "@/stores/actions/guilds";
import { can } from "@/stores/permission";
import { ForumReactionSettings } from "@/views/guilds/ForumEmojiSettings";
import { openModal } from "@/views/menus/shared";
import { ToggleSetting } from "@/views/settings/ui";
import { hasPermission, parsePermissions, Permissions } from "@/utils/permissions";
import { TagLabel } from "./PostTags";
import "./forumGuide.css";

const VIEW = Permissions.VIEW_CHANNEL;
const SEND = Permissions.SEND_MESSAGES;

function overwrite(channel: Channel, id: string) {
  const entry = channel.permission_overwrites?.find((row) => row.id === id);
  return { allow: parsePermissions(entry?.allow), deny: parsePermissions(entry?.deny) };
}

function postingMask(channel: Channel) {
  return channel.guild_id && hasPermission(overwrite(channel, channel.guild_id).deny, VIEW) ? VIEW | SEND : SEND;
}

export function everyoneCanPost(channel: Channel) {
  const role = channel.guild_id && getSortedRoles(channel.guild_id).find(({ id }) => id === channel.guild_id);
  if (!role) return false;
  const { allow, deny } = overwrite(channel, role.id);
  return hasPermission((parsePermissions(role.permissions) & ~deny) | allow, VIEW | SEND);
}

export function postingRoles(channel: Channel): Role[] {
  if (!channel.guild_id) return [];
  const mask = postingMask(channel);
  return getSortedRoles(channel.guild_id).filter((role) => role.id === channel.guild_id ? everyoneCanPost(channel)
    : channel.permission_overwrites?.some(({ id }) => id === role.id) && hasPermission(overwrite(channel, role.id).allow, mask));
}

function PostPermissions({ channel, close }: { channel: Channel; close(): void }) {
  const roles = getSortedRoles(channel.guild_id ?? "").filter((role) => role.id !== channel.guild_id && !role.managed);
  const [initial] = useState(() => new Set(postingRoles(channel).map(({ id }) => id)));
  const [selected, setSelected] = useState<ReadonlySet<string>>(initial);
  const [query, setQuery] = useState("");
  const [state, setState] = useState<"busy" | "failed">();
  const everyone = channel.guild_id ?? "";
  const set = (id: string, on: boolean) => setSelected((old) => {
    const next = new Set(old);
    if (on) next.add(id);
    else next.delete(id);
    return next;
  });
  async function save() {
    setState("busy");
    const mask = postingMask(channel);
    const draft = (choice: "allow" | "neutral" | "deny"): OverwriteDraft => mask & VIEW ? { VIEW_CHANNEL: choice, SEND_MESSAGES: choice } : { SEND_MESSAGES: choice };
    try {
      for (const id of [...selected].filter((entry) => !initial.has(entry))) await saveOverwrite(channel.id, { id, type: 0 }, draft("allow"));
      for (const id of [...initial].filter((entry) => !selected.has(entry))) await saveOverwrite(channel.id, { id, type: 0 }, draft(id === everyone ? "deny" : "neutral"));
      close();
    } catch { setState("failed"); }
  }
  const term = query.trim().replace(/^@/, "").toLowerCase();
  return <Modal title={t("TFGnmk")} onClose={close} dismissable={state !== "busy"} footer={<>
    <Button variant="secondary" onClick={close} disabled={state === "busy"}>{t("ETE/oC")}</Button>
    <Button onClick={() => void save()} submitting={state === "busy"} disabled={!selected.size}>{t("R3BPH+")}</Button>
  </>}>
    <div className="forumGuide-form">
      <TextInput value={query} onChange={setQuery} placeholder={t("8kKqCW")} aria-label={t("8kKqCW")} />
      <div className="forumGuide-roles scroller-thin">{roles.filter(({ name }) => name.toLowerCase().includes(term)).map((role) =>
        <Checkbox key={role.id} checked={selected.has(role.id)} onChange={(on) => set(role.id, on)}>{role.name}</Checkbox>)}</div>
      <ToggleSetting title={t("kPwwA/")} subtitle={tx("l7Ercq", {})} value={selected.has(everyone)} onChange={(on) => set(everyone, on)} />
      {state === "failed" && <Text role="alert" variant="body-sm/normal" color="text-feedback-critical">{t("mgZKZP")}</Text>}
    </div>
  </Modal>;
}

export const openPostPermissions = (channel: Channel) => openModal((close) => <PostPermissions channel={channel} close={close} />);

function DefaultReaction({ channel, close }: { channel: Channel; close(): void }) {
  const [reaction, setReaction] = useState(channel.default_reaction_emoji ?? null);
  const [state, setState] = useState<"busy" | "failed">();
  async function save() {
    const current = getChannel(channel.id);
    if (!current) return close();
    setState("busy");
    try {
      await saveChannel(current.id, { default_reaction_emoji: reaction });
      close();
    } catch { setState("failed"); }
  }
  return <Modal title={t("XlDE3k")} subtitle={t("lVqhdd")} onClose={close} dismissable={state !== "busy"} footer={<>
    <Button variant="secondary" onClick={close} disabled={state === "busy"}>{t("ETE/oC")}</Button>
    <Button onClick={() => void save()} submitting={state === "busy"}>{t("R3BPH+")}</Button>
  </>}>
    <ForumReactionSettings channel={channel} reaction={reaction} onChange={setReaction} disabled={state === "busy"} />
    {state === "failed" && <Text role="alert" variant="body-sm/normal" color="text-feedback-critical">{t("F75nNl")}</Text>}
  </Modal>;
}

export const openDefaultReaction = (channel: Channel) => openModal((close) => <DefaultReaction channel={channel} close={close} />);

const recommended = ["Chill", "Experienced", "Beginner Friendly", "18+", "Women Only", "LGBTQ+ Friendly"];

function RecommendedTags({ channel, close }: { channel: Channel; close(): void }) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const existing = new Set(channel.available_tags?.map(({ name }) => name));
  const toggle = (name: string) => setSelected((old) => {
    const next = new Set(old);
    if (!next.delete(name)) next.add(name);
    return next;
  });
  async function save() {
    setBusy(true);
    setError("");
    try {
      if (!can(Permissions.MANAGE_CHANNELS, getChannel(channel.id))) throw new Error(t("RW4lJz"));
      for (const name of selected) {
        await changeForumTag(channel.id, { action: "create", fields: { name, moderated: false, emoji_id: null, emoji_name: null } });
        toggle(name);
      }
      close();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      setBusy(false);
    }
  }
  return <Modal title={t("JWRsCC")} subtitle={t("578719")} onClose={close} dismissable={!busy} footer={<>
    <Button variant="secondary" onClick={close} disabled={busy}>{t("ETE/oC")}</Button>
    <Button onClick={() => void save()} submitting={busy}>{t("R3BPH+")}</Button>
  </>}>
    {error && <InlineNotice type="critical" role="alert">{error}</InlineNotice>}
    <div className="forumTags forumGuide-tags">
      {recommended.map((name) => {
        const added = existing.has(name);
        return <Tooltip key={name} text={added ? t("7aCPJG") : undefined}><span><button type="button" className="forumFilterTag wc-focus-ring" disabled={added || busy} aria-pressed={added || selected.has(name)}
          onClick={() => toggle(name)}><TagLabel tag={{ id: name, name, moderated: false, emoji_id: null, emoji_name: null }} /></button></span></Tooltip>;
      })}
    </div>
    <TextButton className="forumGuide-selectAll" disabled={busy} onClick={() => setSelected(new Set(recommended.filter((name) => !existing.has(name))))}>{t("F5YBmi")}</TextButton>
  </Modal>;
}

export const openRecommendedTags = (channel: Channel) => openModal((close) => <RecommendedTags channel={channel} close={close} />);
