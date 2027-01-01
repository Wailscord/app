import { ChannelType, type Message } from "@/discord/types";
import { t } from "@/i18n";
import type { ClientMessage } from "../message";
import { defaultReportValues, invalidReportValues } from "@/views/chat/message/reportFieldValues";
import type { ReportMenu, ReportNode, ReportNodeId, ReportValue, ReportValues } from "@/views/chat/message/reportMenu";
import { LinkStatus, LinkType } from "@/views/familyCenter/types";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { readJSON, writeJSON } from "../core";
import { on } from "../dispatcher";
import { ensureFamilyCenter, useFamilyCenter } from "../familyCenter";
import { getChannel, isSpamRequest } from "../channel";
import { requestPreview } from "../requestPreviews";
import { canReadHistory, channelBarrier } from "../channelAccess";
import { canFlagMessage } from "./modReports";
import { getCurrentUser, getUser, useUserStore } from "../user";
import { privatePanelSession, type PrivatePanelSession } from "./privatePanelSession";
import { snowflake } from "@/utils/snowflake";
import { surveyAction } from "../surveys";

interface Selection {
  node: ReportNode;
  values: ReportValues;
  label: string;
}
export interface ReportPage {
  node: ReportNode;
  values: ReportValues;
  history: Selection[];
  accepted?: boolean;
  subtype?: string;
}

function menuNode(menu: ReportMenu, id: ReportNodeId) {
  const node = Object.hasOwn(menu.nodes, id) ? menu.nodes[id] : undefined;
  if (!node || String(node.id) !== String(id) || !Array.isArray(node.elements) ||
    node.elements.some((element) => !element || typeof element.type !== "string") ||
    node.children != null && (!Array.isArray(node.children) || node.children.some((item) => !Array.isArray(item) || typeof item[0] !== "string"))) {
    throw new Error("Invalid report menu");
  }
  return node;
}

function visit(menu: ReportMenu, target: ReportNodeId, history: Selection[]): ReportPage {
  const seen = new Set(history.map(({ node }) => String(node.id)));
  while (true) {
    const id = String(target);
    if (seen.has(id) || id === String(menu.success_node_id) || id === String(menu.fail_node_id)) throw new Error("Invalid report destination");
    const node = menuNode(menu, target);
    if (node.elements.some((e) => e.type === "success")) throw new Error("Unsubmitted report");
    if (node.button?.type !== "next" || !node.elements.some((e) => e.type === "skip")) {
      return { node, values: defaultReportValues(node.elements), history };
    }
    if (node.button.target == null) throw new Error("Missing report destination");
    seen.add(id);
    target = node.button.target;
  }
}

export function reportAction(node: ReportNode) {
  return node.is_auto_submit ? "submit" : node.button?.type;
}

function guardianRecipients() {
  const me = getCurrentUser(), family = useFamilyCenter.getState();
  if (me?.nsfw_allowed !== false || hidePersonalInformation(useStreamerMode.getState()) || !family.linksInitialized || family.linksError) return;
  const links = family.links.filter((link) => link.link_type === LinkType.Parent && link.link_status === LinkStatus.Active);
  if (!links.length || links.length > 3) return;
  links.sort((a, b) => Date.parse(a.updated_at) - Date.parse(b.updated_at));
  const recipients: { id: string; username: string; updated: string }[] = [];
  for (const link of links) {
    const id = link.user_id;
    const user = family.users.get(id) ?? getUser(id);
    if (!user?.username || user.id !== id || id === me.id || recipients.some((r) => r.id === id)) return;
    recipients.push({ id, username: user.username, updated: link.updated_at });
  }
  return recipients;
}

interface Activity { busy: boolean; latest?: symbol; calls: Map<string, number> }
const reports = new WeakMap<object, Activity>();

const callsKey = "VoiceCallReportStore";
interface SavedCalls { account: string; calls: Record<string, number> }

function savedCalls(account: string | null) {
  const saved = readJSON<SavedCalls | null>(callsKey, null);
  return new Map(saved && saved.account === account ? Object.entries(saved.calls) : []);
}
on("LOGOUT", () => globalThis.localStorage?.removeItem(callsKey));

function reportActivity() {
  const { authSession, currentUserId } = useUserStore.getState();
  if (!authSession) throw new DOMException("Unavailable report", "AbortError");
  let activity = reports.get(authSession);
  if (!activity) {
    activity = { busy: false, calls: savedCalls(currentUserId) };
    reports.set(authSession, activity);
  }
  return activity;
}

function guardianNotification(activity: Activity, token: symbol, mounted: () => boolean) {
  let shared = false;
  let recipients: ReturnType<typeof guardianRecipients>;
  function offerCurrent() {
    if (!recipients || activity.latest !== token) return false;
    const current = guardianRecipients();
    return current?.length === recipients.length && recipients.every(({ id, username, updated }, index) => {
      const next = current[index];
      return id === next.id && username === next.username && updated === next.updated;
    });
  }
  const session = privatePanelSession(() => mounted() && offerCurrent());
  async function share() {
    session.assertCurrent();
    if (activity.busy || shared) throw new DOMException("Inactive guardian notification", "AbortError");
    activity.busy = true;
    try {
      await session.request("POST", "/family-center/share-iar-with-parents");
      session.assertCurrent();
      shared = true;
    } finally { activity.busy = false; }
  }
  return async () => {
    if (activity.latest !== token || getCurrentUser()?.nsfw_allowed !== false || hidePersonalInformation(useStreamerMode.getState())) return;
    await ensureFamilyCenter();
    recipients ??= guardianRecipients();
    if (!recipients || !offerCurrent()) return;
    session.assertCurrent();
    const [first, second, third] = recipients;
    return {
      names: { count: recipients.length, parent1: first.username, parent2: second?.username, parent3: third?.username },
      current: offerCurrent, share, get shared() { return shared; },
    };
  };
}

type ReportMessage = Pick<ClientMessage, "id" | "channel_id" | "author" | "state">;

function assertSpamPreview(message: ReportMessage) {
  const channel = getChannel(message.channel_id);
  const preview = requestPreview(message.channel_id);
  if (!channel || !isSpamRequest(channel) || !preview || preview === "failed" || preview.id !== message.id ||
    preview.author.id !== message.author.id || (channel.recipient_ids?.[0] ?? channel.recipients?.[0]?.id) !== message.author.id) {
    throw new DOMException("Inactive spam request", "AbortError");
  }
}

export function messageReport(message: ReportMessage, mounted: () => boolean, firstDM = false) {
  const { currentUserId } = useUserStore.getState();
  if (!currentUserId || currentUserId === message.author.id || message.state === "SEND_FAILED") {
    throw new DOMException("Unavailable report", "AbortError");
  }
  return createReport({ name: firstDM ? "first_dm" : "message", channel_id: message.channel_id, message_id: message.id },
    mounted, firstDM ? () => assertSpamPreview(message) : undefined);
}

export function moderatorMessageReport(message: ReportMessage, mounted: () => boolean) {
  const available = () => {
    if (!canFlagMessage(message)) throw new DOMException("Unavailable report", "AbortError");
  };
  available();
  return createReport({ name: "report_to_mod_message", channel_id: message.channel_id, message_id: message.id }, mounted, available);
}

export type AppReportSource =
  | { entrypoint: "app_directory"; channelId?: never }
  | { entrypoint: "user_profile"; guildId?: string; channelId?: never }
  | { entrypoint: "user_profile_widget"; channelId?: never }
  | { entrypoint: "app_launcher" | "activity_ui_popout" | "activity_ui_channel_call" | "app_channel_context_menu"; channelId: string }
  | { entrypoint: "authorized_apps_settings"; channelId?: string };

export function applicationReport(id: string, mounted: () => boolean, source: AppReportSource) {
  const { entrypoint, channelId } = source;
  if (!snowflake(id)) throw new DOMException("Unavailable report", "AbortError");
  if (channelId == null) {
    const guild_id = source.entrypoint === "user_profile" ? source.guildId : undefined;
    return createReport({ name: "application", application_id: id, entrypoint, ...(guild_id && { guild_id }) }, mounted);
  }
  const guildId = getChannel(channelId)?.guild_id;
  return createReport({ name: "application", application_id: id, entrypoint,
    channel_id: channelId, ...(guildId && { guild_id: guildId }) }, () => {
    const channel = getChannel(channelId);
    return mounted() && channel?.guild_id === guildId &&
      (entrypoint === "app_channel_context_menu" && guildId ? !channelBarrier(channel, guildId) : canReadHistory(channel));
  });
}

export function profileReport(userId: string, guildId: string | undefined, mounted: () => boolean) {
  if (!snowflake(userId)) throw new DOMException("Unavailable report", "AbortError");
  return createReport({ name: "user", user_id: userId, ...(guildId && { guild_id: guildId }) }, mounted);
}

export function widgetReport(userId: string, widgetId: string, mounted: () => boolean) {
  if (!snowflake(userId)) throw new DOMException("Unavailable report", "AbortError");
  return createReport({ name: "widget", user_id: userId, widget_id: widgetId }, mounted);
}

export type ChannelReportTarget = { guild_id: string; channel_id: string } & (
  { name: "stage_channel"; stage_instance_id: string } | { name: "voice_call"; media_session_id?: string; location?: string }
);

export function channelReport(target: ChannelReportTarget, mounted: () => boolean, available: () => boolean) {
  const { name, guild_id, channel_id } = target;
  const identity: ChannelReportTarget = name === "stage_channel" ? { name, guild_id, channel_id, stage_instance_id: target.stage_instance_id }
    : { name, guild_id, channel_id, ...(target.media_session_id && { media_session_id: target.media_session_id }),
      ...(target.location && { location: target.location }) };
  return createReport(identity, mounted, () => {
    if (!available()) throw new DOMException("The session ended", "AbortError");
  });
}

export type EventReportTarget = { guild_id: string; guild_scheduled_event_id: string; channel_id?: string };

export function eventReport({ guild_id, guild_scheduled_event_id, channel_id }: EventReportTarget, mounted: () => boolean) {
  return createReport({ name: "guild_scheduled_event", guild_id, guild_scheduled_event_id, ...(channel_id && { channel_id }) }, mounted);
}

function reportedCall(activity: Activity, media: string, receipt?: unknown) {
  const { calls } = activity, now = Date.now();
  for (const [id, until] of calls) if (!(until > now)) calls.delete(id);
  const account = useUserStore.getState().currentUserId;
  if (validReportId(receipt) && account) {
    calls.set(media, now + 86_400_000);
    writeJSON(callsKey, { account, calls: Object.fromEntries(calls) } satisfies SavedCalls);
  }
  return calls.has(media);
}

function alreadyReported(): ReportPage {
  return { accepted: true, history: [], values: {}, node: {
    id: 0, header: t("OI28bW"), subheader: t("KyJJ2U"), info: t("k2Kyqz"), button: { type: "done" },
    elements: [{ type: "success" }, { type: "leave_voice_call" }, { type: "leave_guild" }],
  } };
}

export function guildReport(guild_id: string, mounted: () => boolean) {
  return createReport({ name: "guild", guild_id }, mounted);
}

export function directoryReport(channel_id: string, guild_id: string, mounted: () => boolean) {
  return createReport({ name: "guild_directory_entry", channel_id, guild_id }, mounted);
}

type ReportTarget = ChannelReportTarget | { name: "guild_directory_entry"; channel_id: string; guild_id: string } | ({ name: "guild_scheduled_event" } & EventReportTarget) | { name: "message" | "first_dm" | "report_to_mod_message"; channel_id: string; message_id: string }
  | { name: "user"; user_id: string; guild_id?: string }
  | { name: "guild"; guild_id: string }
  | { name: "widget"; user_id: string; widget_id: string }
  | { name: "application"; application_id: string; entrypoint: AppReportSource["entrypoint"]; channel_id?: string; guild_id?: string };

const feedbackVariant = "_first_dm_ham_v1";
const safetyVariant = "safety_alerts_v1";
const headlessVariant = "safety_alerts_headless_v1";

function safetyCurrent(message: ClientMessage, current: () => boolean) {
  const { channel_id, id, author: { id: sender } } = message;
  return () => {
    const channel = getChannel(channel_id);
    return current() && channel?.type === ChannelType.DM && !channel.guild_id && canReadHistory(channel) &&
      (channel.recipient_ids?.[0] ?? channel.recipients?.[0]?.id) === sender && sender !== useUserStore.getState().currentUserId &&
      message.author.id === sender && message.channel_id === channel_id && message.id === id && !message.guild_id && !message.state;
  };
}

export function safetyMessageReport(message: Message, current: () => boolean) {
  return createReport({ name: "message", channel_id: message.channel_id, message_id: message.id },
    safetyCurrent(message, current), undefined, safetyVariant);
}

export async function reportSafetyMessage(message: Message, current: () => boolean): Promise<void> {
  await headlessReport("message", message, safetyCurrent(message, current));
}

export async function forwardNonSpam(message: ReportMessage, current: () => boolean) {
  await headlessReport("first_dm", message, current);
}

function validReportId(value: unknown) {
  return typeof value === "string" ? value.trim() !== "" : Number.isSafeInteger(value);
}

async function headlessReport(name: "message" | "first_dm", { channel_id, id: message_id }: ReportMessage, current: () => boolean) {
  const variant = name === "message" ? headlessVariant : feedbackVariant;
  const session = privatePanelSession(current);
  const activity = reportActivity();
  const menu = await session.request<ReportMenu>("GET", `/reporting/menu/${name}`, undefined, { variant: [variant] });
  session.assertCurrent();
  if (menu?.variant !== variant || !validReportId(menu.version) || !validReportId(menu.root_node_id) || !validReportId(menu.success_node_id) ||
    String(menu.root_node_id) === String(menu.success_node_id) || activity.busy) throw new DOMException("Unavailable report", "AbortError");
  activity.busy = true;
  activity.latest = undefined;
  try {
    await session.request("POST", `/reporting/${name}`, {
      name, channel_id, message_id, variant, version: menu.version, language: menu.language ?? "en", breadcrumbs: [menu.root_node_id], elements: {},
    });
    session.assertCurrent();
  } finally { activity.busy = false; }
}

function validateInteractiveMenu(menu: ReportMenu, variant?: typeof safetyVariant) {
  if (!menu || !validReportId(menu.version) || typeof menu.variant !== "string" || menu.variant === feedbackVariant ||
    menu.variant === headlessVariant || (menu.variant === safetyVariant) !== (variant === safetyVariant) ||
    !validReportId(menu.root_node_id) || !validReportId(menu.success_node_id)) throw new Error("Invalid report menu");
  menuNode(menu, menu.success_node_id);
}

function previousPage(page: ReportPage): ReportPage {
  const previous = page.history.at(-1);
  if (!previous) throw new Error("No previous report page");
  return { node: previous.node, values: previous.values, history: page.history.slice(0, -1) };
}

function sendReport(session: PrivatePanelSession, target: ReportTarget, menu: ReportMenu,
  path: Pick<ReportPage, "node" | "values">[], checkTarget?: () => void) {
  const endpoint = target.name === "report_to_mod_message" ? `/channels/${target.channel_id}/${target.message_id}/mod-report` : `/reporting/${target.name}`;
  return session.request<{ report_id?: unknown }>("POST", endpoint, {
    version: menu.version, variant: menu.variant, language: menu.language ?? "en",
    breadcrumbs: path.map((step) => step.node.id), elements: Object.fromEntries(path.flatMap((step) => Object.entries(step.values))),
    ...target,
  }, undefined, checkTarget);
}

function createReport(target: ReportTarget, mounted: () => boolean, checkTarget?: () => void, variant?: typeof safetyVariant) {
  const activity = reportActivity();
  const token = Symbol();
  const session = privatePanelSession(mounted);
  const offer = guardianNotification(activity, token, mounted);
  const media = target.name === "voice_call" && target.media_session_id;
  let menu: ReportMenu;
  let page: ReportPage;
  function editable() {
    session.assertCurrent();
    if (!page || page.accepted || activity.busy) throw new DOMException("Inactive report", "AbortError");
  }
  return {
    assertCurrent: session.assertCurrent,
    async load() {
      session.assertCurrent();
      if (page) return page;
      checkTarget?.();
      if (media && reportedCall(activity, media)) return page = alreadyReported();
      const result = await session.request<ReportMenu>("GET", `/reporting/menu/${target.name}`, undefined, variant && { variant: [variant] });
      session.assertCurrent();
      checkTarget?.();
      if (page) return page;
      validateInteractiveMenu(result, variant);
      menu = result;
      page = visit(menu, menu.root_node_id, []);
      return page;
    },
    change(name: string, value: ReportValue) {
      editable();
      if (!page.node.elements.some((field) => field.name === name)) throw new Error("Unknown report field");
      page = { ...page, values: { ...page.values, [name]: value } };
      return page;
    },
    next(index?: number) {
      editable();
      const { node, values, history } = page;
      const option = index == null ? undefined : node.children?.[index];
      const target = index == null && reportAction(node) === "next" ? node.button?.target : option?.[1];
      if (target == null || invalidReportValues(node.elements, values)) throw new Error("Invalid report choice");
      page = visit(menu, target, [...history, { node, values, label: option?.[0] ?? "" }]);
      return page;
    },
    back() {
      editable();
      return page = previousPage(page);
    },
    async submit() {
      editable();
      const { node, values, history } = page;
      if (reportAction(node) !== "submit" || invalidReportValues(node.elements, values)) throw new Error("Incomplete report");
      if (media && reportedCall(activity, media)) return page = alreadyReported();
      activity.busy = true;
      activity.latest = undefined;
      try {
        const receipt = await sendReport(session, target, menu, [...history, { node, values }], checkTarget);
        session.assertCurrent();
        surveyAction("report_submitted");
        if (media) reportedCall(activity, media, receipt?.report_id);
        activity.latest = token;
        page = { node: menu.nodes[menu.success_node_id], values: {}, history: [], accepted: true, subtype: node.report_type };
        return page;
      } finally { activity.busy = false; }
    },
    async closeSpam() {
      session.assertCurrent();
      if (target.name !== "first_dm" || !page?.accepted) throw new DOMException("Inactive spam report", "AbortError");
      await session.request("DELETE", `/channels/${target.channel_id}`, undefined, { silent: ["false"] }, checkTarget);
    },
    async guardianOffer() {
      session.assertCurrent();
      if (page?.accepted && page.node.elements.some((e) => e.type === "share_with_parents")) return offer();
    },
  };
}
