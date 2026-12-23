import { useMemo, useState, type ReactNode } from "react";
import { Anchor, ConfirmModal, Heading, Text } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t, tx } from "@/i18n";
import { ChevronSmallDownIcon, ChevronSmallUpIcon, CircleErrorIcon } from "@/icons";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import type { PromptDraft } from "@/stores/actions/serverOnboardingPrompts";
import { onboardingChannels, questionCoverage, type PromptChannels } from "@/stores/actions/serverOnboardingPromptsChannels";
import { useChannelTree } from "@/stores/channel";
import { useMember } from "@/stores/member";
import { useRolePreview } from "@/stores/rolePreview";
import { useCurrentUser } from "@/stores/user";
import { channelTypeIcon } from "../ChannelIcon";
import ServerOnboardingPromptsChannels from "./ServerOnboardingPromptsChannels";
import ServerOnboardingPromptsQuestions from "./ServerOnboardingPromptsQuestions";
import "./serverOnboardingPrompts.css";

interface ModeProps {
  mode: number;
  busy: boolean;
  changeMode(mode: number): void;
}

export function OnboardingMode({ mode, busy, changeMode }: ModeProps) {
  const [confirm, setConfirm] = useState(false);
  const advanced = mode === 1;
  return <>
    <button className="obPromptLink" type="button" disabled={busy} onClick={() => setConfirm(true)}>
      {t(advanced ? "OmpxWy" : "ozsQBC")}
    </button>
    {confirm && !busy && <ConfirmModal title={t(advanced ? "49+ONj" : "YB9xUF")} confirmText={t(advanced ? "R9GHya" : "ts6u6r")}
      cancelText={t("ETE/oC")} onClose={() => setConfirm(false)} onConfirm={() => changeMode(advanced ? 0 : 1)}>
      {t(advanced ? "TLkoOt" : "BcGGVn")}
    </ConfirmModal>}
  </>;
}

export function OnboardingExamples() {
  return <Anchor href="https://support.discord.com/hc/en-us/articles/10394859532823">{t("Ok55Kh")}</Anchor>;
}

function Coverage({ channels, value, busy }: { channels: PromptChannels; value: PromptDraft; busy: boolean }) {
  const [open, setOpen] = useState(false);
  const { missing, total, covered } = questionCoverage(channels, value);
  const percent = total ? 100 * covered / total : 100;
  const remaining = Math.ceil(0.85 * total) - covered;
  const Caret = open ? ChevronSmallDownIcon : ChevronSmallUpIcon;
  return <section className="obPromptCoverage">
    <button className="obPromptProgress" type="button" disabled={busy} aria-expanded={open} onClick={() => setOpen(!open)}>
      {percent <= 85 && <CircleErrorIcon size="xs" color="var(--status-warning)" />}
      <Text tag="span" variant="body-xs/medium" color="text-muted">{tx("nMVKCX", { numChannelsMissing: missing.length })}</Text>
      <span className="obPromptMeter"><span style={{ width: `${percent}%`, background: percent > 85 ? "var(--status-positive)" : "var(--status-warning)" }} /></span>
      <Caret size="md" />
    </button>
    {open && <div className="obPromptCoverageDetails">
      <Text variant="body-xs/semibold" color="text-muted">{t("0FM4i+")}</Text>
      <div className="obPromptPills">{missing.map((channel) => {
        const Icon = channelTypeIcon(channel);
        return <Text key={channel.id} tag="span" variant="body-xs/normal" color="interactive-text-active"><Icon size="xxs" />{channel.name}</Text>;
      })}</div>
      <Text variant="body-xs/normal" className="obPromptNote" color="text-muted">
        {remaining > 0 ? <><CircleErrorIcon size="xs" />{tx("sX8890", { numChannels: remaining })}</> : t("o4s29v")}
      </Text>
    </div>}
  </section>;
}

export interface PromptEditorProps {
  guild: Guild;
  page: "channels" | "questions";
  value: PromptDraft;
  change(next: PromptDraft): void;
  busy: boolean;
  changeMode(mode: number): void;
  preview(): void;
  wizard: boolean;
  session: PrivatePanelSession;
  topReadChannelIds?: readonly string[];
  children?: ReactNode;
}

export default function ServerOnboardingPrompts(props: PromptEditorProps) {
  const { guild, value, busy, changeMode, preview, page, wizard, children } = props;
  const tree = useChannelTree(guild.id), user = useCurrentUser(), member = useMember(guild.id, user?.id), roles = useRolePreview(guild.id);
  const channels = useMemo(() => onboardingChannels(guild), [guild, tree, user, member, roles]);
  const defaults = useMemo(() => new Set(value.default_channel_ids), [value.default_channel_ids]);
  const questions = <ServerOnboardingPromptsQuestions key={page} {...props} channels={channels} defaults={defaults} />;
  const modeControl = <OnboardingMode mode={value.mode} busy={busy} changeMode={changeMode} />;
  if (page === "channels") return <ServerOnboardingPromptsChannels {...props} channels={channels} defaults={defaults} modeControl={modeControl}>
    {value.mode === 1 && questions}
  </ServerOnboardingPromptsChannels>;
  return <div className="obPromptEditor">
    <Heading variant="heading-lg/semibold">{t(value.mode === 1 ? "AGjtFv" : "dqCzoT")}</Heading>
    <Text variant="body-sm/normal">{t("q/6MLL")}</Text>
    <Text className="obPromptLinks" variant="body-sm/medium" color="text-link" inert={busy}>
      <OnboardingExamples />
      <button type="button" className="obPromptLink" disabled={busy} onClick={preview}>{t("6gsjdM")}</button>
      {modeControl}
    </Text>
    <Coverage channels={channels} value={value} busy={busy} />
    {wizard && children}
    {questions}
  </div>;
}
