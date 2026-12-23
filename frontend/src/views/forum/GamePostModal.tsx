import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button, FormItem, Modal, Switch, Text, Tooltip } from "@/components/common";
import type { Channel } from "@/discord/types";
import { t } from "@/i18n";
import { createForumPost, useForumPostCooldown } from "@/stores/actions/channels";
import { GAME_DESCRIPTION_LIMIT, gameForum, gamePostTitle } from "@/stores/actions/forumCreate";
import { gamePostParty, reviewedParty, type GamePostParty } from "@/stores/actions/gamePost";
import { ActionError, messageContent } from "@/stores/actions/messages";
import { useCachedGameVersion } from "@/stores/actions/statusGames";
import { getChannel, useChannel } from "@/stores/channel";
import { canReadHistory, useAccess } from "@/stores/channelAccess";
import { fixedForumTag, MAX_POST_TAGS, requiresTag } from "@/stores/forum";
import { useCan } from "@/stores/permission";
import { useActivities, useStatus } from "@/stores/presence";
import { getSelectedChannelId, useSelectedChannelId } from "@/stores/selected";
import { canPostExpression } from "@/stores/stickerAccess";
import { useUserSetting, setting } from "@/stores/userSettings";
import { Permissions } from "@/utils/permissions";
import { GameInviteVisibility } from "@/views/activities/inviteToGame";
import { currentEmojiPackScope, useEmojiPackScope, type EmojiPackScope } from "@/views/chat/emojiPackTarget";
import { CharacterCount } from "@/views/composer/MessageLength";
import { outgoingContent } from "@/views/composer/content";
import type { EditorHandle } from "@/views/composer/editor/Editor";
import { showActionError } from "@/views/menus/alert";
import { useUIState } from "@/views/uiState";
import { usePostDraft } from "./draft";
import { ComposerTags, PostSlowmode } from "./PostControls";
import { PostEditor } from "./PostEditor";

interface Props {
  parent: Channel;
  scope: EmojiPackScope;
  close(): void;
  children: ReactNode;
}

export function GamePostModal({ parent, scope, close, children }: Props) {
  const channel = useChannel(parent.id);
  const live = useEmojiPackScope(parent.id, parent.guild_id);
  const selected = useSelectedChannelId();
  const writable = useAccess(() => canPostExpression(getChannel(parent.id)) && canReadHistory(getChannel(parent.id)));
  const current = !!channel && gameForum(channel) && channel.game_id === parent.game_id && channel.guild_id === parent.guild_id &&
    writable && selected === parent.id && live && currentEmojiPackScope(scope);
  useLayoutEffect(() => { if (!current) close(); }, [current, close]);
  return current ? <Form key={parent.id} parent={channel} scope={scope} close={close}>{children}</Form> : null;
}

function PartyOption({ account, parent, share, disabled, update }: {
  account: string; parent: Channel; share?: GamePostParty; disabled: boolean; update(party?: GamePostParty): void;
}) {
  useActivities(account);
  useStatus(account);
  useUserSetting(() => setting("status", "showCurrentGame"));
  useCachedGameVersion();
  const offer = gamePostParty(parent);
  const available = share ?? offer;
  if (!available) return null;
  return <div className="gamePostToggle gamePostConsent">
    <FormItem title={t("iKbEZx", { name: available.activity.name })} description={<GameInviteVisibility channel={parent} />} />
    <Switch aria-label={t("BcAABv")} checked={!!share} disabled={disabled} onChange={enabled => update(enabled ? offer : undefined)} />
  </div>;
}

function Form({ parent, scope, close, children }: Props) {
  const editor = useRef<EditorHandle>(null);
  const mounted = useRef(false);
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const draft = usePostDraft(scope.account, parent);
  const manage = useCan(Permissions.MANAGE_THREADS, parent);
  const cooldown = useForumPostCooldown(parent);
  const [value, setValue] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [attempted, setAttempted] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [share, setShare] = useState<GamePostParty>();
  const tags = parent.available_tags?.filter(tag => !tag.moderated || manage) ?? [];
  const applied = selected.filter(id => tags.some(tag => tag.id === id));
  const noMic = tags.find(tag => fixedForumTag(parent, tag));
  const voice = !noMic || !applied.includes(noMic.id);
  const missing = requiresTag(parent) && !applied.length;
  const sending = !!draft.draft.sending;
  const disabled = sending || !!cooldown || !messageContent(value.trim()).content || value.length > GAME_DESCRIPTION_LIMIT;
  function updateTags(ids: string[]) { setSelected(ids); setFailure(undefined); }
  async function publish() {
    if (disabled) return;
    setAttempted(true);
    if (missing) return;
    const content = outgoingContent(value, parent.guild_id ?? null, { channelId: parent.id });
    const job = draft.begin();
    if (!job) return;
    setFailure(undefined);
    const active = () => mounted.current && job.active() && currentEmojiPackScope(scope) &&
      getSelectedChannelId() === parent.id && canReadHistory(getChannel(parent.id));
    let sent = false;
    try {
      const thread = await createForumPost(parent, { name: gamePostTitle(content), content, appliedTags: applied, party: share }, active);
      sent = true;
      if (!active()) return;
      close();
      useUIState.getState().setSidePanel(parent.id, { kind: "thread", panel: { parentChannelId: parent.id, threadId: thread.id } });
    } catch (error) {
      if (active()) {
        if (share && !reviewedParty(parent, share)) setShare(undefined);
        if (error instanceof ActionError) showActionError(error);
        else setFailure(error instanceof Error ? error.message : t("fEptJP"));
      }
    } finally { job.finish(sent); }
  }
  return <Modal className="gamePostModal" title={t("tOsHsu")} onClose={close} dismissable={!sending} onClosing={() => { if (sending) return false; }}
    footer={<>
      <Button variant="secondary" disabled={sending} onClick={close}>{t("ETE/oC")}</Button>
      <Button className="gamePostSubmit" submitting={sending} disabled={disabled} onClick={publish}>{t("CumH4u")}</Button>
    </>}>
    <div className="gamePostForm">
      <FormItem title={t("/mEbGf")} required>
        <div className="gamePostDescription">
          <PostEditor channel={parent} value={value} onChange={text => { setValue(text); setFailure(undefined); }}
            disabled={sending} editor={editor} limit={GAME_DESCRIPTION_LIMIT} preview={false} />
          {value.length >= GAME_DESCRIPTION_LIMIT && <div className="gamePostRemaining"><CharacterCount
            remaining={GAME_DESCRIPTION_LIMIT - value.length} selectOverflow={() => editor.current?.selectOverflow?.()} /></div>}
        </div>
      </FormItem>
      {(!!tags.length || missing) && <FormItem title={t("KM6lRG")} required={requiresTag(parent)}
        error={attempted && missing ? t("xPfNQi") : undefined} description={t("yoIAe/", { tagsMax: MAX_POST_TAGS })}>
        <ComposerTags wrap tags={tags} selected={applied} guildId={parent.guild_id} disabled={sending} onChange={updateTags} />
      </FormItem>}
      <div className="gamePostToggle">
        <FormItem title={t("Xd2NFi")} description={t("G91SYQ")} />
        <Tooltip text={!noMic ? t("0s2ICk", { noMicTagName: "No Mic" }) : ""}><span>
          <Switch aria-label={t("Xd2NFi")} checked={voice} disabled={sending || !noMic || voice && applied.length >= MAX_POST_TAGS}
            onChange={enabled => { if (noMic) updateTags(enabled ? applied.filter(id => id !== noMic.id) : [...applied, noMic.id]); }} />
        </span></Tooltip>
      </div>
      <PartyOption account={scope.account} parent={parent} share={share} disabled={sending}
        update={party => { setShare(party); setFailure(undefined); }} />
      {children}
      {!!parent.rate_limit_per_user && <PostSlowmode rate={parent.rate_limit_per_user} until={cooldown} />}
      {failure && <Text role="alert" color="text-feedback-critical">{failure}</Text>}
    </div>
  </Modal>;
}
