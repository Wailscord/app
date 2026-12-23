import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button, Checkbox, EmptyState, Field, Modal, Spinner, Text, useFieldIds } from "@/components/common";
import type { Emoji } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { animateEmoji, useUserSetting } from "@/stores";
import { EMOJI_MAX_KB, EMOJI_MIME_TYPES, emojiAlias, getGuildEmojiAccess, readEmoji } from "@/stores/actions/guildEmoji";
import { DiscordAPIError } from "@/stores/actions/messages";
import type { CreatorPanelProps } from "@/stores/actions/serverCreator";
import {
  fetchSubscriberEmojis, saveSubscriberEmoji, subscriberEmojis, type SubscriberEmojiChange,
} from "@/stores/actions/serverCreatorEmoji";
import { SUBSCRIBER_EMOJI_LIMIT, subscriberEmojiChoices } from "@/stores/actions/serverCreatorEmojiPolicy";
import { useAccess } from "@/stores/channelAccess";
import { onDispatch } from "@/stores/dispatcher";
import { emojiURL } from "@/utils/cdn";
import type { RoleListing } from "@/views/roleSubscriptions/data";
import { EmojiTable } from "./EmojiTable";
import "./serverCreatorEmoji.css";

type Dialog = { emoji: Emoji & { id: string } } | { image: string; name: string };

function EmojiAccess({ dialog, choices, disabled, saving, error, close, save }: {
  dialog: Dialog; choices: RoleListing[]; disabled: boolean; saving: boolean; error: string;
  close(): void; save(change: SubscriberEmojiChange): void;
}) {
  const animate = useUserSetting(animateEmoji);
  const [selected, setSelected] = useState(() => new Set("emoji" in dialog ? dialog.emoji.roles : []));
  const roles = choices.filter((tier) => selected.has(tier.role_id)).map((tier) => tier.role_id);
  const all = choices.length > 0 && roles.length === choices.length;
  const name = "emoji" in dialog ? dialog.emoji.name : dialog.name;
  const src = "emoji" in dialog ? emojiURL(dialog.emoji.id, animate && !!dialog.emoji.animated, 40) : dialog.image;
  return <Modal title={t("nP7nDY")} subtitle={t("I4SYUF")} onClose={close} dismissable={!saving} footer={<>
    <Button variant="secondary" disabled={saving} onClick={close}>{t("ETE/oC")}</Button>
    <Button disabled={disabled || !roles.length} submitting={saving} onClick={() => save({ ...dialog, roles })}>{t("R3BPH+")}</Button>
  </>}>
    <div className="creatorEmojiPreview">
      <img width={40} height={40} src={src} alt="" />
      <Text>:{name}:</Text>
    </div>
    <div className="creatorEmojiChoices">
      <Checkbox checked={all} disabled={disabled || !choices.length} onChange={(checked) => setSelected(new Set(checked ? choices.map((tier) => tier.role_id) : []))}>
        <Text tag="span" variant="body-md/semibold" color="text-strong">{t("Ve/y5z")}</Text>
      </Checkbox>
      {!choices.length && <Text variant="body-sm/normal" color="text-subtle">{t("SpxYoT")}</Text>}
      {choices.map((tier) => <Checkbox key={tier.role_id} disabled={disabled} checked={selected.has(tier.role_id)} onChange={(checked) => {
        const next = new Set(selected);
        if (checked) next.add(tier.role_id);
        else next.delete(tier.role_id);
        setSelected(next);
      }}>
        {tier.name}{tier.archived && <Text tag="span" className="creatorEmojiArchive" variant="body-xs/semibold">{t("nhbtEl")}</Text>}
      </Checkbox>)}
    </div>
    {error && <Text role="alert" color="text-feedback-critical" variant="body-sm/normal">{error}</Text>}
  </Modal>;
}

function saveError(error: unknown) {
  if (error instanceof DiscordAPIError) {
    if (error.status === 429) return t("Whhv4w");
    if (error.status === 403) return t("RW4lJz");
    if (error.code === 30008) return t("jP/Rqm");
    if (error.code === 30018) return t("6v5dP/");
    if (error.code === 50045 || error.code === 50138) return t("kIO9jy", { maxSize: EMOJI_MAX_KB });
  }
  return t("iLdiqY");
}

function useEmojiList(session: CreatorPanelProps["session"], guildId: string, enabled: boolean) {
  const [load, setLoad] = useState<"loading" | "ready" | "failed">("loading");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let refresh = false;
    let fetching = false;
    async function fetchList() {
      if (fetching) { refresh = true; return; }
      fetching = true;
      do {
        refresh = false;
        try {
          await fetchSubscriberEmojis(session, guildId);
          if (active) setLoad("ready");
        } catch { if (active) setLoad("failed"); }
      } while (active && refresh);
      fetching = false;
    }
    void fetchList();
    const unsubscribe = onDispatch(({ t, d }) => {
      if (t === "GUILD_EMOJIS_UPDATE" && d && typeof d === "object" && "guild_id" in d && d.guild_id === guildId) void fetchList();
    });
    return () => { active = false; unsubscribe(); };
  }, [session, guildId, revision, enabled]);
  return { load, retry() { setLoad("loading"); setRevision((n) => n + 1); } };
}

export default function ServerCreatorEmoji({ guild, groups, session, readOnly, busy, onState }: CreatorPanelProps) {
  const ids = useFieldIds();
  const picker = useRef<HTMLInputElement>(null);
  const canUpload = useAccess(() => getGuildEmojiAccess(guild.id)?.canUpload);
  const access = getGuildEmojiAccess(guild.id);
  const { load, retry } = useEmojiList(session, guild.id, !!access);
  const [dialog, setDialog] = useState<Dialog>();
  const [pending, setPending] = useState<"file" | "save">();
  const [error, setError] = useState("");
  const emojis = useMemo(() => subscriberEmojis(guild).reverse(), [guild]);
  const choices = useMemo(() => subscriberEmojiChoices(guild.roles, groups), [guild.roles, groups]);
  const slots = Math.max(0, SUBSCRIBER_EMOJI_LIMIT - emojis.length);
  const disabled = readOnly || busy || !!pending || load !== "ready";
  const uploadDisabled = disabled || !canUpload || !slots;
  const [renaming, setRenaming] = useState(false);
  const dirty = !!dialog || renaming;
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; onState({ dirty: false, busy: false }); };
  }, [onState]);
  useLayoutEffect(() => { onState({ dirty, busy: !!pending }); }, [dirty, pending, onState]);
  useEffect(() => {
    if (dialog && !access) setDialog(undefined);
  }, [dialog, emojis, readOnly, access]);

  async function choose(file: File) {
    if (uploadDisabled) return;
    setError("");
    setPending("file");
    try {
      const image = await readEmoji(file);
      session.assertCurrent();
      if (mounted.current) setDialog({ image, name: emojiAlias(file.name.split(".")[0]) });
    } catch (e) {
      if (mounted.current) setError(e instanceof Error ? e.message : t("+ITMYX"));
    } finally { if (mounted.current) setPending(undefined); }
  }

  async function save(change: SubscriberEmojiChange) {
    if (disabled) return;
    setError("");
    setPending("save");
    try {
      await saveSubscriberEmoji(session, guild.id, groups, change);
      if (!mounted.current) return;
      if ("image" in change) showToast(t("r0w9m/"), { kind: "success" });
      setDialog(undefined);
    } catch (e) {
      if (mounted.current) setError(saveError(e));
    } finally { if (mounted.current) setPending(undefined); }
  }

  if (!access) return <Text role="alert" color="text-feedback-critical">{t("RW4lJz")}</Text>;
  const target = dialog && "emoji" in dialog ? emojis.find((emoji) => emoji.id === dialog.emoji.id) : undefined;
  return <div className="creatorEmoji">
    <Field ids={ids} label={t("LDT0Q/")} description={t("H9Jxp6", { maxSlots: SUBSCRIBER_EMOJI_LIMIT })} disabled={readOnly}>
      <input hidden ref={picker} type="file" accept={EMOJI_MIME_TYPES.join(",")} disabled={uploadDisabled} onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (file) void choose(file);
      }} />
      <Button id={ids.controlId} aria-describedby={ids.descriptionId} disabled={uploadDisabled} submitting={pending === "file" || (pending === "save" && !!dialog && "image" in dialog)}
        onClick={() => picker.current?.click()}>{t("AuPtov")}</Button>
    </Field>
    {!dialog && error && <Text role="alert" variant="body-sm/normal" color="text-feedback-critical">{error}</Text>}
    <fieldset className="creatorEmojiList">
      <Text tag="legend" variant="body-lg/medium" color="text-strong">{t("lu1ZQ2")}</Text>
      <Text variant="body-sm/normal">{t("sgL8sI", { count: slots })}</Text>
      {load === "failed" && <div className="creatorEmojiError">
        <Text variant="body-sm/normal" color="text-feedback-critical" role="alert">{t("4sILBU")}</Text>
        <Button size="small" variant="link" onClick={retry}>{t("w3ND8L")}</Button>
      </div>}
      {!emojis.length ? (load === "loading" ? <Spinner type="spinningCircle" /> : load === "ready" && <EmptyState title={t("SpxYoT")} />) :
        <EmojiTable guildId={guild.id} emojis={emojis} canEdit={readOnly ? undefined : access.canEdit} disabled={disabled}
          edit={(emoji) => { setError(""); setDialog({ emoji }); }} rename={(emoji, name) => save({ emoji, name })} remove={(emoji) => save({ emoji, remove: true })} onEditing={setRenaming} />}
    </fieldset>
    {dialog && <EmojiAccess dialog={dialog} choices={choices} saving={pending === "save"} error={error}
      disabled={"image" in dialog ? uploadDisabled : disabled || !target || !access.canEdit(target)}
      close={() => { setDialog(undefined); setError(""); }} save={save} />}
  </div>;
}
