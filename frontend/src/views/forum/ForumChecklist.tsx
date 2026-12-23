import { useEffect, useState, type ReactNode } from "react";
import { Clickable, Heading, Text, cx } from "@/components/common";
import type { Channel } from "@/discord/types";
import { t, tx } from "@/i18n";
import { CheckmarkLargeIcon, ChevronSmallRightIcon, CircleErrorIcon, CircleInformationIcon, MaximizeIcon, MinimizeIcon, XSmallIcon } from "@/icons";
import { getChannel, useCan, useCurrentUser, useGuildStore } from "@/stores";
import { gameForum } from "@/stores/actions/forumCreate";
import { MANAGE_CHANNEL } from "@/stores/actions/channelSettings";
import { setForumGuideHidden, useForumGuideHidden } from "@/stores/forumGuide";
import { intToHex, timestampFromId } from "@/utils";
import { ChannelActionModal } from "@/views/guilds/ChannelActionModal";
import { openForumTagDialog } from "@/views/guilds/ForumTagSettings";
import { openModal } from "@/views/menus/shared";
import { openForumExamples } from "./ForumExamples";
import { openDefaultReaction, openPostPermissions, openRecommendedTags, postingRoles } from "./ForumSetupDialogs";
import "./forumGuide.css";

const DAY = 86_400_000;

interface Step { name: string; description: ReactNode; done: boolean; warn?: boolean; extra?: ReactNode; open(): void }

function openSettings(channel: Channel) {
  openModal((close) => <ChannelActionModal channel={channel} onClose={close} initialTab="overview" />);
}

function checklist(channel: Channel, account: string, hasPosts: boolean, focusComposer: () => void): Step[] {
  const game = gameForum(channel);
  const roles = postingRoles(channel);
  const everyone = roles.some(({ id }) => id === channel.guild_id);
  const tags = channel.available_tags?.length ?? 0;
  const steps: Step[] = [{
    name: t("/Ax2gs"), description: t("gAIOfg"), done: everyone, warn: roles.length > 0 && !everyone, open: () => openPostPermissions(channel),
    extra: roles.length > 0 && <span className="forumGuide-pills" role="group" aria-label={t("PCs0oo", { numRoles: roles.length })}>{roles.map((role) =>
      <span key={role.id} className="body-sm/normal"><i style={{ background: intToHex(role.color) ?? "var(--role-default)" }} />{role.name}</span>)}</span>,
  }];
  if (game) steps.push({ name: t("5a7Pjb"), description: t("MKZ+Ky"), done: tags > 1, open: () => openRecommendedTags(channel) });
  else steps.push({ name: t("UgJu1e"), description: t("3C6/G1"), done: !!channel.topic, open: () => openSettings(channel) });
  steps.push(
    { name: t("xiBFCi"), description: t("wCv4Oz"), done: tags > (game ? 1 : 0), open: () => { openSettings(channel); openForumTagDialog(channel.id, account); } },
    { name: t("QlyC9s"), description: t("+50LJg"), done: channel.default_reaction_emoji != null, open: () => openDefaultReaction(channel) },
  );
  if (!game) steps.push({
    name: t("6A0O64"), done: hasPosts, open: focusComposer,
    description: tx("ysxcAw", { onClick: "examples", $link: (children, key) => <button key={key} type="button" className="forumGuide-link" onClick={(event) => {
      event.stopPropagation();
      if (channel.guild_id) openForumExamples(channel.guild_id);
    }}>{children}</button> }),
  });
  return steps;
}

export function ModeratorsOnly() {
  return <Text tag="span" variant="body-xs/normal" className="forumGuide-private"><CircleInformationIcon size="xxs" />{t("znhX2R")}</Text>;
}

export function ForumChecklist({ channel, hasPosts, focusComposer }: { channel: Channel; hasPosts: boolean; focusComposer(): void }) {
  const manage = useCan(MANAGE_CHANNEL, channel);
  const hidden = useForumGuideHidden(channel.id);
  const account = useCurrentUser()?.id;
  const [open, setOpen] = useState(!hasPosts);
  useGuildStore((s) => s.v);
  const steps = manage && !hidden && account ? checklist(channel, account, hasPosts, focusComposer) : [];
  const done = steps.filter((step) => step.done).length;
  const complete = steps.length > 0 && done === steps.length;
  const [finished] = useState(complete);
  const expires = complete && (finished || Date.now() - timestampFromId(channel.id) < 15 * DAY);
  useEffect(() => {
    if (!expires) return;
    const timer = setTimeout(() => { if (getChannel(channel.id)) setForumGuideHidden(channel.id, true); }, finished ? 0 : 60_000);
    return () => clearTimeout(timer);
  }, [channel.id, expires, finished]);
  if (!steps.length || finished) return null;
  const Toggle = open ? MinimizeIcon : MaximizeIcon;
  return <section className="forumGuide" aria-label={t("LhlgY9")}>
    <div className="forumGuide-header">
      <Heading variant="heading-sm/semibold">{t("LhlgY9")}</Heading>
      <Text tag="span" variant="heading-sm/medium" className="forumGuide-count">{t("9L+8bz", { numCompleted: done, numSteps: steps.length })}</Text>
      <ModeratorsOnly />
      <button type="button" className="forumGuide-button" aria-label={t(open ? "iTcuma" : "dcl9MQ")} aria-expanded={open} onClick={() => setOpen(!open)}><Toggle size="xs" /></button>
      <button type="button" className="forumGuide-button" aria-label={t("WAI6xu")} onClick={() => setForumGuideHidden(channel.id, true)}><XSmallIcon size="xs" /></button>
    </div>
    {open && <ol className="forumGuide-steps">{steps.map((step) => <li key={step.name}>
      <Clickable className={cx("forumGuide-step", step.done && "forumGuide-done")} aria-label={step.name} onClick={step.open}>
        <span className="forumGuide-state">{step.warn ? <CircleErrorIcon size="custom" width={20} height={20} color="var(--icon-feedback-critical)" />
          : step.done ? <span className="forumGuide-check"><CheckmarkLargeIcon size="xxs" /></span> : <span className="forumGuide-circle" />}</span>
        <span className="forumGuide-text">
          <Text tag="span" variant="body-md/medium" color={step.done ? "text-default" : "text-strong"}>{step.name}</Text>
          <Text tag="span" variant="body-sm/normal">{step.description}</Text>
          {step.extra}
        </span>
        <ChevronSmallRightIcon size="custom" width={12} height={12} />
      </Clickable>
    </li>)}</ol>}
  </section>;
}
