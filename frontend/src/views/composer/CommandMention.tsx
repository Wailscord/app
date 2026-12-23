import { useMemo } from "react";
import { ConfirmModal, Text } from "@/components/common";
import { t } from "@/i18n";
import { getDraft } from "@/stores/local";
import { openModal } from "@/views/menus/shared";
import type { SlashCommand } from "./autocomplete/commands";
import { commandTarget, selectMention, useCommandTargets, type CommandTarget } from "./commandTargets";
import { focusComposer } from "./store";
import { resolveMention, useInstalledIndexes } from "./launcherCommands";

interface CommandMentionProps {
  channelId?: string;
  commandId: string;
  commandName: string;
}

export function openCommandLink(target: CommandTarget, command: SlashCommand, source: "mention" | "profile") {
  const { id } = target.channel;
  const current = () => commandTarget(useCommandTargets.getState(), id) === target;
  const draft = getDraft(id);
  if (!draft) return selectMention(target, command, draft, source);
  if (!current() || !command.available?.()) return;
  openModal((close) => <ConfirmModal title={t("pe26Cj")} confirmText={t("VkKicb")} onClose={() => {
    close();
    if (current()) focusComposer(id);
  }} onConfirm={() => selectMention(target, command, draft, source)}>
    <Text variant="body-md/normal">{t("+awCIy")}</Text>
  </ConfirmModal>);
}

export function CommandMention(props: CommandMentionProps) {
  const target = useCommandTargets((targets) => commandTarget(targets, props.channelId));
  return target?.mentions ? <ActiveMention {...props} target={target} /> : <span className="mention wrapper commandMention">/{props.commandName}</span>;
}

function ActiveMention({ channelId, commandId, commandName, target }: CommandMentionProps & { target: CommandTarget }) {
  const { indexes, access } = useInstalledIndexes(channelId);
  const command = useMemo(() => indexes && access && resolveMention(indexes, access, commandId, commandName),
    [indexes, access, commandId, commandName]);
  if (!command) return <span className="mention wrapper commandMention">/{commandName}</span>;
  return <button type="button" className="mention wrapper interactive commandMention" onClick={(event) => {
    event.stopPropagation();
    openCommandLink(target, command, "mention");
  }}>/{command.displayName}</button>;
}
