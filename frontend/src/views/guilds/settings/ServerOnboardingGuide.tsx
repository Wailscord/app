import { Fragment, useEffect, useId, useRef, useState } from "react";
import { Avatar, Button, Heading, TabBar, Text, Tooltip, cx } from "@/components/common";
import type { Channel, Guild } from "@/discord/types";
import { t, tx } from "@/i18n";
import { BookCheckIcon, CheckmarkLargeIcon, CirclePlusIcon, CrownIcon, DragIcon, PencilIcon, TextIcon, XSmallIcon } from "@/icons";
import { requestMembers } from "@/stores/actions/members";
import { guideAuthor, guideTarget, type GuideDraft, type GuideResource, type GuideTask } from "@/stores/actions/serverOnboardingGuide";
import { maxGuideResources, maxGuideTasks, validGuideEmoji } from "@/stores/actions/serverOnboardingGuidePolicy";
import { useChannelTree } from "@/stores/channel";
import { useAccess } from "@/stores/channelAccess";
import { readJSON, writeJSON } from "@/stores/core";
import { useMember } from "@/stores/member";
import { useCurrentUser, useUser } from "@/stores/user";
import { getTheme, useUserSetting } from "@/stores/userSettings";
import { assetURL, displayAvatarURL, displayName } from "@/utils";
import { ChannelIcon, channelTypeIcon } from "../ChannelIcon";
import { GuideChannelDialog, GuideSignDialog } from "./ServerOnboardingGuideDialogs";
import { GuideBanner, guideThumbnail } from "./ServerOnboardingGuideMedia";
import "./serverOnboardingGuide.css";

interface GuideProps {
  guild: Guild;
  value: GuideDraft;
  change(next: GuideDraft): void;
  busy: boolean;
  preview(): void;
  wizard: boolean;
}

type Editor = { kind: "sign" } | { kind: "task" | "resource"; index: number };

function WelcomeSign({ guild, value, busy, edit }: Pick<GuideProps, "guild" | "value" | "busy"> & { edit(): void }) {
  const { author_ids, message } = value.welcome_message;
  const author = useUser(author_ids[0]), member = useMember(guild.id, author_ids[0]);
  const me = useCurrentUser();
  const eligible = useAccess(() => !!author && guideAuthor(guild, author.id));
  useEffect(() => {
    if (author_ids.length) requestMembers(guild.id, author_ids);
  }, [guild.id, author_ids]);
  if (!message && !author_ids.length) return <Button size="small" onClick={edit} disabled={busy}>{t("9Z+aEP")}</Button>;
  const name = displayName(me);
  return <button type="button" className="onboardGuideSign wc-focus-ring" disabled={busy} onClick={edit} aria-label={t("bt75uw")}>
    {author && eligible ? <>
      <Avatar className="onboardGuideAvatar" aria-hidden size={48} src={displayAvatarURL(author, member, guild.id)} />
      <Text tag="span" className="onboardGuideAuthor" variant="body-sm/semibold" color="text-strong">
        {displayName(author, member)}{guild.owner_id === author.id && <CrownIcon size="xxs" color="var(--text-feedback-warning)" />}
      </Text>
    </> : <Text tag="span" color="text-feedback-critical">{t("4m7gtn")}</Text>}
    <Text tag="span" variant="body-md/medium">{message.split("[@username]").map((part, i) => <Fragment key={i}>
      {i > 0 && <strong>@{name}</strong>}{part}
    </Fragment>)}</Text>
    <PencilIcon size="sm" className="onboardGuideSignEdit" />
  </button>;
}

function GuideRow({ guild, row, action, edit, busy }: {
  guild: Guild; row: GuideResource; action?: GuideTask; edit(): void; busy: boolean;
}) {
  const errorId = useId();
  const channel = useAccess(() => guideTarget(guild.id, row.channel_id, action ? 0 : "resource"));
  const canChat = useAccess(() => action?.action_type !== 1 || !!guideTarget(guild.id, row.channel_id, 1));
  const error = !channel ? t(action ? "CbTEKP" : "kTdL8X") : !canChat ? t("fIF2Uy") :
    !validGuideEmoji(row.emoji, guild.emojis) ? t("wAkIZW") : undefined;
  const image = channel && guideThumbnail(row, !!action);
  const Icon = channel ? channelTypeIcon(channel, guild) : TextIcon;
  return <>
    <div className={cx("onboardGuideCard", error && "invalid")}>
      {image && !row.emoji ? <img src={image} alt="" width={action ? 48 : 32} height={action ? 48 : 32} draggable={false} /> :
        action && <span className="onboardGuideGlyph">{image ? <img src={image} alt="" width={24} height={24} draggable={false} /> : <Icon size="md" />}</span>}
      <div className="onboardGuideLabel">
        <Text variant="body-md/semibold" color="text-strong">{row.title}</Text>
        {action ? channel && <Text variant="body-xs/medium">{t("Ngk8Nr", { channelName: channel.name ?? "" })}</Text> :
          row.description && <Text variant="body-xs/medium" color="text-muted" lineClamp={1}>{row.description}</Text>}
      </div>
      <Tooltip text={t("bt75uw")}><Button variant="icon-only" size="small" icon={PencilIcon} aria-label={t("bt75uw")}
        aria-describedby={error ? errorId : undefined} onClick={edit} disabled={busy} /></Tooltip>
    </div>
    {error && <Text id={errorId} variant="body-xs/medium" color="text-feedback-critical">{error}</Text>}
  </>;
}

function move<T>(rows: T[], from: number, to: number) {
  const next = rows.slice();
  next.splice(from, 1);
  next.splice(to, 0, rows[from]);
  return next;
}

function GuideList({ guild, value, change, task, busy, edit }: Pick<GuideProps, "guild" | "value" | "change" | "busy"> & {
  task?: boolean; edit(index: number): void;
}) {
  const rows = task ? value.new_member_actions : value.resource_channels;
  const source = useRef<number | null>(null);
  const [hover, setHover] = useState<number>();
  function stop() {
    source.current = null;
    setHover(undefined);
  }
  function reorder(from: number, to: number) {
    if (busy || from === to || to < 0 || to >= rows.length) return;
    change(task ? { ...value, new_member_actions: move(value.new_member_actions, from, to) } :
      { ...value, resource_channels: move(value.resource_channels, from, to) });
  }
  return <div className="onboardGuideRows">
    {rows.map((row, i) => <div key={row.channel_id} className={cx("onboardGuideRow", hover === i && source.current !== null &&
      (source.current < i ? "dropAfter" : source.current > i && "dropBefore"))}
      onDragOver={(event) => {
        if (busy || source.current == null) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        setHover(i);
      }} onDrop={(event) => {
        if (source.current === null) return;
        event.preventDefault();
        reorder(source.current, i);
        stop();
      }}>
      <button type="button" className="onboardGuideDrag wc-focus-ring" disabled={busy || rows.length < 2}
        aria-label={`${t("4UBqwA")} / ${t("b73Gwa")}: ${row.title}`} aria-keyshortcuts="ArrowUp ArrowDown"
        draggable={!busy && rows.length > 1} onDragStart={(event) => {
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("text/plain", row.channel_id);
          source.current = i;
        }} onDragEnd={stop} onKeyDown={(event) => {
          if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
          event.preventDefault();
          reorder(i, i + (event.key === "ArrowUp" ? -1 : 1));
        }}><DragIcon size="xs" /></button>
      <GuideRow guild={guild} row={row} action={task ? value.new_member_actions[i] : undefined} edit={() => edit(i)} busy={busy} />
    </div>)}
    {task && <div className="onboardGuideCard"><span className="onboardGuideGlyph"><BookCheckIcon size="md" /></span>
      <Text variant="body-md/semibold" color="text-strong">{t("K/i3iQ")}</Text></div>}
    {rows.length < (task ? maxGuideTasks : maxGuideResources) && <button type="button" className="onboardGuideAdd wc-focus-ring" disabled={busy} onClick={() => edit(rows.length)}>
      <CirclePlusIcon size="xs" /><Text tag="span" variant="body-md/normal" color="inherit">{t(task ? "qce3EM" : "w9/qGY")}</Text>
    </button>}
  </div>;
}

function Recommendations({ guild, value, change, busy }: Pick<GuideProps, "guild" | "value" | "change" | "busy">) {
  const tree = useChannelTree(guild.id), me = useCurrentUser();
  const key = `wailscord-guide-dismissed:${me?.id}:${guild.id}`;
  const [dismissed, setDismissed] = useState(() => readJSON<string[]>(key, []));
  const { resource_channels: rows } = value;
  if (rows.length >= maxGuideResources) return null;
  const suggestions: Channel[] = [];
  outer: for (const group of tree) for (const channel of group.channels) {
    if (channel.id === guild.rules_channel_id || dismissed.includes(channel.id) || rows.some((row) => row.channel_id === channel.id) ||
      !channel.name || channel.name.length > 30 || !guideTarget(guild.id, channel.id, "resource")) continue;
    suggestions.push(channel);
    if (suggestions.length === 5) break outer;
  }
  if (!suggestions.length) return null;
  return <div className="onboardGuideSuggestions">
    <Text variant="body-md/semibold">{t("WThgAR")}</Text>
    <div className="onboardGuideSplit">
      <Text variant="body-xs/medium" color="text-muted">{t("YtNI8C")}</Text>
      <button type="button" className="onboardGuideOption wc-focus-ring" disabled={busy} onClick={() => {
        const ids = [...dismissed, ...suggestions.map((channel) => channel.id)];
        setDismissed(ids);
        writeJSON(key, ids);
      }}><CheckmarkLargeIcon size="xs" />{t("aLqZTl")}</button>
    </div>
    <div>{suggestions.map((channel) => <div className="onboardGuideSuggestion" key={channel.id}>
      <ChannelIcon channel={channel} guild={guild} /><Text variant="body-sm/normal">{channel.name}</Text>
      <Button size="small" disabled={busy} onClick={() => {
        if (!channel.name || !guideTarget(guild.id, channel.id, "resource")) return;
        change({ ...value, resource_channels: [...rows, { channel_id: channel.id, title: channel.name, description: "" }] });
      }}>{t("OYkgVk")}</Button>
    </div>)}</div>
  </div>;
}

function GuideExample({ busy, preview }: Pick<GuideProps, "busy" | "preview">) {
  const [tab, select] = useState("new");
  const light = useUserSetting(getTheme) === "light";
  const image = light ? tab === "new" ? "9eed2700cdfe94f3.png" : "f74f9647377fa769.png" :
    tab === "new" ? "d16043e709602f96.png" : "47c38ca77bf70eb5.png";
  return <aside className="onboardGuideExample">
    <Text variant="body-sm/medium">{t("EVV6uZ")}</Text>
    <button type="button" className="wc-focus-ring" disabled={busy} onClick={preview} aria-label={t("6gsjdM")}>
      <img src={assetURL(image)} alt={t("ST4UOy")} />
    </button>
    <TabBar type="top-pill" selected={tab} onSelect={select} aria-label={t("ST4UOy")} items={[
      { id: "new", label: t("4e5u3l"), disabled: busy }, { id: "existing", label: t("cmkOsU"), disabled: busy },
    ]} />
  </aside>;
}

export default function ServerOnboardingGuide(props: GuideProps) {
  const { guild, value, busy, change } = props;
  const [editor, edit] = useState<Editor>();
  const close = () => edit(undefined);
  function commit(next: GuideDraft) {
    if (!busy) change(next);
    close();
  }
  const dialog = { guild, value, change: commit, close };
  return <div className="onboardGuide">
    <div>
      <section>
        <Heading variant="heading-lg/semibold">{t("tbUZVr")}</Heading>
        <Text className="onboardGuideIntro" variant="body-sm/medium">{t("DvHCq5")}</Text>
        <WelcomeSign {...props} edit={() => edit({ kind: "sign" })} />
      </section>
      <section>
        <Heading variant="heading-lg/semibold">{t("roY/wu")}</Heading>
        <Text className="onboardGuideIntro" variant="body-sm/medium">{tx("/lWYYS")}</Text>
        <Text variant="body-sm/medium">{t("MjVwl8")}</Text>
        <div className="onboardGuideBadExample">
          <span className="onboardGuideGlyph"><XSmallIcon size="md" /></span>
          <div><Text variant="body-md/semibold" color="text-strong">{t("wyARgw")}</Text><Text variant="body-xs/medium" color="text-muted">{t("lhsK1V")}</Text></div>
        </div>
        <GuideList {...props} task edit={(index) => edit({ kind: "task", index })} />
      </section>
      <section>
        <Heading variant="heading-lg/semibold">{t("hEjHyH")}</Heading>
        <div className="onboardGuideIntro"><Text variant="body-sm/medium">{t("YnvKVE")}</Text>
          <ul>{(["6jEvRU", "Fq+UsH", "LeEPoH"] as const).map((key) => <li key={key}><Text tag="span" variant="body-sm/medium">{t(key)}</Text></li>)}</ul>
        </div>
        <Recommendations {...props} />
        <GuideList {...props} edit={(index) => edit({ kind: "resource", index })} />
      </section>
      <GuideBanner guild={guild} value={value.pendingHeader} busy={busy} change={(pendingHeader) => change({ ...value, pendingHeader })} />
    </div>
    <GuideExample busy={busy} preview={props.preview} />
    {!busy && editor && (editor.kind === "sign" ? <GuideSignDialog {...dialog} /> :
      <GuideChannelDialog {...dialog} index={editor.index} task={editor.kind === "task"} />)}
  </div>;
}
