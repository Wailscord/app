import type { ReactNode } from "react";
import { Text } from "@/components/common";
import type { ForumTag } from "@/discord/types";
import { t, tx, type MessageKey } from "@/i18n";
import { getEmojis } from "@/stores/guild";
import type { AuditChange } from "@/stores/actions/moderation";
import { getChannel, getRole } from "@/stores";
import { calendarFormat, type PermissionName } from "@/utils";
import { AccessoryEmoji } from "@/views/chat/accessories/emoji";
import { TagLabel } from "@/views/forum/PostTags";
import { auditPermissionLabel } from "../../permissionLabels";
import { AppName } from "./AppName";
import { AuditIcon } from "./AuditIcon";
import { changeKey } from "./changeText";
import { Action, isHiddenChange, type ActionType, type AuditLog } from "./records";
import { findUser, hexColor, type AuditContext, type ResolvedChange, type ResolvedLog } from "./resolve";

type Props = { log: ResolvedLog; context: AuditContext };

const removedFlags: Record<number, MessageKey> = { 1: "S5kuWQ", 2: "CMweGA", 4: "8qpgcz" };
const addedFlags: Record<number, MessageKey> = { 1: "5G8ZD4", 2: "1QLRYb", 4: "4YLtzC" };

function SubList({ items }: { items: ReactNode[] }) {
  return items.map((item, index) => <div key={index} className="auditSubItem">{item}</div>);
}

interface Answer {
  id: string;
  title: string;
  description?: string | null;
  role_ids?: string[];
  channel_ids?: string[];
}

function Row({ log, type, children, changes }: { log: AuditLog; type?: ActionType; children: ReactNode; changes?: ReactNode[] }) {
  return <li>
    <div className="auditItemTitle">{type && <AuditIcon action={log.action} type={type} />}<Text variant="body-md/normal">{children}</Text></div>
    {!!changes?.length && <div className="auditItemChanges">
      {changes.map((change, index) => <Text key={index} variant="body-md/normal">{change}</Text>)}
    </div>}
  </li>;
}

const without = <T,>(from: T[], other: T[]) => from.filter((item) => !other.includes(item));
const line = (key: MessageKey, name: string, values: string[]) => values.length ? [tx(key, { [name]: values.join(", ") })] : [];

function answerChanges(before: Answer, after: Answer, names: (answer: Answer) => { roles: string[]; channels: string[] }) {
  const old = names(before), next = names(after);
  return [
    ...line("R+km+d", "roles", without(next.roles, old.roles)), ...line("xIVRoU", "roles", without(old.roles, next.roles)),
    ...line("iYowX4", "channels", without(next.channels, old.channels)), ...line("JLdJpL", "channels", without(old.channels, next.channels)),
    ...(["title", "description"] as const).filter((key) => before[key] !== after[key])
      .map((key) => tx("0698za", { key, oldValue: before[key], newValue: after[key] })),
  ];
}

function AnswerChanges({ log, change, guildId }: { log: AuditLog; change: AuditChange; guildId: string }) {
  const list = (value: unknown) => Array.isArray(value) ? value as Answer[] : [];
  const before = list(change.old_value), after = list(change.new_value);
  const names = ({ role_ids = [], channel_ids = [] }: Answer) => ({
    roles: role_ids.map((id) => getRole(guildId, id)?.name).filter((name) => name != null).map((name) => `@${name}`),
    channels: channel_ids.map((id) => getChannel(id)?.name).filter((name) => name != null).map((name) => `#${name}`),
  });
  const match = (answers: Answer[], id: string) => answers.find((answer) => answer.id === id);
  return <ul className="auditAnswers">
    {after.filter(({ id }) => !match(before, id)).map((answer) => {
      const { roles, channels } = names(answer);
      return <Row key={answer.id} log={log} type="create" changes={[...line("gt/5z1", "roles", roles), ...line("4q006W", "channels", channels)]}>
        {tx("CZ1tyo", { title: answer.title })}
      </Row>;
    })}
    {before.filter(({ id }) => !match(after, id)).map(({ id, title }) => <Row key={id} log={log} type="delete">{tx("m3dt+K", { title })}</Row>)}
    {after.map((answer) => {
      const old = match(before, answer.id);
      const changes = old && answerChanges(old, answer, names);
      return !!changes?.length && <Row key={answer.id} log={log} type="update" changes={changes}>{tx("WZO+ia", { title: answer.title })}</Row>;
    })}
  </ul>;
}

interface WelcomeMessage { author_ids?: string[]; message?: string }
interface GuideEntry { channel_id: string; title: string }

function GuideChanges({ log, change, context }: { log: AuditLog; change: AuditChange; context: AuditContext }) {
  if (change.key === "welcome_message") {
    const before = change.old_value as WelcomeMessage | null | undefined, after = change.new_value as WelcomeMessage | null | undefined;
    const author = (message: WelcomeMessage | null | undefined) => findUser(context, message?.author_ids?.[0]);
    const oldUser = author(before), newUser = author(after);
    return <ul>
      {oldUser?.id !== newUser?.id && <Row log={log}>{tx("PrOzA+", { oldUser: oldUser?.username ?? t("PoWNfe"), newUser: newUser?.username ?? t("PoWNfe") })}</Row>}
      {before?.message !== after?.message && <Row log={log}>{tx("oB7rBb", { oldMessage: before?.message ?? t("PoWNfe"), newMessage: after?.message })}</Row>}
    </ul>;
  }
  const [added, removed]: MessageKey[] = change.key === "new_member_actions" ? ["oFSu66", "GssWar"] : ["HlGndE", "7pysg6"];
  const list = (value: unknown) => Array.isArray(value) ? value as GuideEntry[] : [];
  const before = list(change.old_value), after = list(change.new_value);
  const missing = (from: GuideEntry[], other: GuideEntry[]) => from.filter((item) => !other.some(({ channel_id }) => channel_id === item.channel_id));
  return <ul>
    {missing(after, before).map((item) => <Row key={item.channel_id} log={log} type="create">{tx(added, { name: item.title })}</Row>)}
    {missing(before, after).map((item) => <Row key={item.channel_id} log={log} type="delete">{tx(removed, { name: item.title })}</Row>)}
  </ul>;
}

function subChanges(log: ResolvedLog, change: ResolvedChange, context: AuditContext): ReactNode {
  const { action, targetType } = log;
  const { key, old_value, new_value } = change;
  if (action === Action.MEMBER_ROLE_UPDATE || (action === Action.INVITE_CREATE && key === "role_ids")) {
    return Array.isArray(new_value) && <SubList items={new_value.map((role: { name: string }) => role.name)} />;
  }
  if (targetType === "role" || action === Action.CHANNEL_OVERWRITE_CREATE || action === Action.CHANNEL_OVERWRITE_UPDATE) {
    return Array.isArray(new_value) && <SubList items={new_value.map((name: PermissionName) => auditPermissionLabel(name, targetType === "overwrite"))} />;
  }
  if ((action === Action.CHANNEL_UPDATE || action === Action.THREAD_UPDATE) && key === "flags") {
    const labels = [
      ...Array.isArray(old_value) ? old_value.map((bit: number) => t(removedFlags[bit])) : [],
      ...Array.isArray(new_value) ? new_value.map((bit: number) => t(addedFlags[bit])) : [],
    ];
    return <SubList items={labels} />;
  }
  if ((action === Action.PROMPT_CREATE || action === Action.PROMPT_UPDATE) && key === "options") {
    return <AnswerChanges log={log} change={change} guildId={context.guildId} />;
  }
  if (targetType === "homeSettings" && (key === "welcome_message" || key === "new_member_actions" || key === "resource_channels")) {
    return <GuideChanges log={log} change={change} context={context} />;
  }
}

const Swatch = ({ color }: { color: string }) => <span className="auditSwatch" style={{ backgroundColor: color }} />;

function Gradient({ value }: { value: unknown }) {
  const { primary_color, secondary_color, tertiary_color } = value as Record<string, number | null | undefined>;
  const colors = [primary_color, secondary_color, tertiary_color].filter((color) => color != null).map(hexColor);
  return colors.map((color, index) => <span key={index}><span className="auditColors">{index > 0 && ", "}{color} </span><Swatch color={color} /></span>);
}

function CustomEmoji({ id, guildId }: { id: unknown; guildId: string }) {
  const emoji = getEmojis(guildId).find((item) => item.id === id);
  return <AccessoryEmoji emoji={{ id: String(id), name: emoji?.name ?? "", animated: emoji?.animated }} />;
}

const appId = (value: unknown) => (value as { application_id?: string } | null | undefined)?.application_id;

function shownValue({ action }: AuditLog, key: string, value: unknown): string | number | null | undefined {
  if (action === Action.MEMBER_UPDATE && key === "communication_disabled_until" && typeof value === "string") {
    return Number.isNaN(Date.parse(value)) ? value : calendarFormat(value);
  }
  return value == null || typeof value === "string" || typeof value === "number" ? value : typeof value === "object" ? null : String(value);
}

function sentence(log: ResolvedLog, change: ResolvedChange, guildId: string) {
  const key = changeKey(log, change);
  if (!key) return null;
  const { old_value: before, new_value: after } = change;
  const tag = (value: unknown) => (_: ReactNode, id: string) => <span key={id} className="forumTag"><TagLabel tag={value as ForumTag} guildId={guildId} /></span>;
  const emoji = (value: unknown) => (_: ReactNode, id: string) => <CustomEmoji key={id} id={value} guildId={guildId} />;
  const app = (value: unknown) => (_: ReactNode, id: string) => <AppName key={id} id={String(value)} />;
  return tx(key, {
    oldValue: shownValue(log, change.key, before), newValue: shownValue(log, change.key, after),
    count: Array.isArray(after) ? after.length : 0, subtarget: log.subtarget ?? change.subtarget ?? "",
    newColorHook: (_, id) => <Swatch key={id} color={String(after)} />, newColorsHook: (_, id) => <Gradient key={id} value={after} />,
    oldTagHook: tag(before), newTagHook: tag(after), oldEmojiHook: emoji(before), newEmojiHook: emoji(after),
    applicationHook: app(appId(before) ?? appId(after)), oldApplicationHook: app(before), newApplicationHook: app(after),
  });
}

const numberColors: Record<ActionType, string> = {
  create: "text-feedback-positive", delete: "text-feedback-critical", update: "text-feedback-warning", all: "text-feedback-warning",
};

export function ChangeDetails({ log, context }: Props) {
  const visible = log.changes.filter((change) => !isHiddenChange(log, change));
  return <div className="auditDetails">{visible.map((change, index) => {
    const text = sentence(log, change, context.guildId);
    return text != null && <div key={index} className="auditDetail">
      <Text variant="mono-md/bold" color={numberColors[log.actionType]}>{String(index + 1).padStart(2, "0")}<span className="auditDash">{"\u2014"}</span></Text>
      <div className="auditChange"><div className="auditSentence">{text}</div>{subChanges(log, change, context)}</div>
    </div>;
  })}</div>;
}
