import { ChannelType } from "@/discord/types";
import type { ReportMenu, ReportNode } from "@/views/chat/message/reportMenu";
import { isSpamRequest } from "@/stores/channel";
import { LinkStatus, LinkType } from "@/views/familyCenter/types";
import { accounts } from "../fixtures/users";
import { dispatch } from "../emitter";
import type { MockState } from "../state";
import { matchesVoiceReport } from "../voice";
import { fail, findMessage, isRecord, noContent, ok, type Route } from "./core";
import { mockFamilyCenter } from "./familyCenter";

const mode = () => new URLSearchParams(globalThis.location?.search).get("messageReport");
const accepted = new WeakSet<MockState>();
function reportMenu(): ReportMenu {
  const review = (id: number, report_type: string): ReportNode => ({
    id, report_type, header: "Review your report", button: { type: "submit" },
    elements: [{ type: "message_preview" }, { type: "breadcrumbs" }],
  });
  const actions = ["success", "mute_users", "block_users", "delete_message", "settings_upsells"];
  if (mode() !== "mute") actions.push("ignore_users");
  if (mode() !== "no-share") actions.push("share_with_parents");
  return {
    root_node_id: 0, success_node_id: 9, version: 1, variant: "offline", language: "en",
    nodes: {
      0: { id: 0, header: "Report Message", subheader: "What’s wrong with this message?", elements: [{ type: "message_preview" }],
        children: [["Spam or scam", 1], ["Harassment or bullying", 2], ["Graphic or disturbing content", 3]] },
      1: { id: 1, header: "Spam or scam", elements: [{ type: "checkbox", name: "spam", should_submit_data: true,
        data: [["spam", "Unwanted messages"], ["scam", "Scam or phishing", "Attempts to trick someone into sending money or personal information"]] }], button: { type: "next", target: 4 } },
      2: { id: 2, header: "Harassment or bullying", elements: [
        { type: "radio_group", name: "target", should_submit_data: true, data: { title: "Who is being targeted?", options: [{ label: "Me", value: "self" }, { label: "Someone else", value: "other" }] } },
        { type: "inline_notice", data: { visible_when: { element_name: "target", value: "other" }, body: "You can also encourage them to report the message." } },
        { type: "free_text", name: "context", data: { title: "Additional context", character_limit: 300, rows: 3 } },
      ], button: { type: "next", target: 5 } },
      3: { id: 3, elements: [{ type: "skip" }], button: { type: "next", target: 6 } },
      4: review(4, "sub_spam"), 5: review(5, "sub_harassment"), 6: review(6, "sub_gore"),
      9: { id: 9, header: "Report Submitted", subheader: "Thanks for helping make Discord safer.", elements: actions.map((type) => ({ type })), button: { type: "done" } },
    },
  };
}

export const reportRoutes: Route[] = [
  { method: "GET", pattern: /^\/reporting\/menu\/(stage_channel|voice_call)$/, handler: ({ params }) => {
    if (mode() === "unavailable") return fail(503, 0, "Unavailable");
    const voice = params[0] === "voice_call";
    const actions = voice ? ["success", "leave_voice_call", "leave_guild"] : ["success"];
    return ok({ root_node_id: 0, success_node_id: 9, version: 1, variant: "offline", language: "en", nodes: {
      0: { id: 0, header: voice ? "Report Call" : "Report Stage", elements: [{ type: "channel_preview" }],
        children: [["Harassment or bullying", 1], ["Dangerous or violent behavior", 2]] },
      1: { id: 1, header: "Harassment or bullying", elements: [{ type: "free_text", name: "context",
        data: { title: "Additional context", character_limit: 300, rows: 3 } }], button: { type: "next", target: 2 } },
      2: { id: 2, header: "Review your report", button: { type: "submit" }, elements: [{ type: "channel_preview" }, { type: "breadcrumbs" }] },
      9: { id: 9, header: "Report Submitted", subheader: "Thanks for helping make Discord safer.",
        elements: actions.map((type) => ({ type })), button: { type: "done" } },
    } } satisfies ReportMenu);
  } },
  { method: "POST", pattern: /^\/reporting\/(stage_channel|voice_call)$/, handler: ({ body, params }, state) => {
    const channel = state.channels.get(String(body.channel_id)), guild = channel && state.guildOf.get(channel.id);
    if (!guild || !channel || guild.id !== body.guild_id || body.name !== params[0] || body.variant !== "offline" ||
        !isRecord(body.elements) || !["[0,1,2]", "[0,2]"].includes(JSON.stringify(body.breadcrumbs)) || mode() === "failed") {
      return fail(400, 50035, "Invalid report");
    }
    const live = body.name === "stage_channel" ? channel.type === ChannelType.GUILD_STAGE_VOICE && !body.media_session_id &&
      !!body.stage_instance_id && guild.stages.get(channel.id)?.id === body.stage_instance_id :
      channel.type === ChannelType.GUILD_VOICE && !body.stage_instance_id && matchesVoiceReport(state, channel.id, body.media_session_id);
    if (!live) return fail(403, 50001, "Missing Access");
    accepted.delete(state);
    return ok({ report_id: crypto.randomUUID() });
  } },
  { method: "GET", pattern: /^\/reporting\/menu\/guild_scheduled_event$/, handler: () => ok({ root_node_id: 0, success_node_id: 9, version: 1, variant: "offline", language: "en", nodes: {
    0: { id: 0, header: "Report Event", elements: [], children: [["Spam or scam", 1], ["Inappropriate content", 1]] },
    1: { id: 1, header: "Review your report", elements: [{ type: "breadcrumbs" }], button: { type: "submit" } },
    9: { id: 9, header: "Report Submitted", elements: [{ type: "success" }], button: { type: "done" } },
  } } satisfies ReportMenu) },
  { method: "POST", pattern: /^\/reporting\/guild_scheduled_event$/, handler: ({ body }) =>
    body.guild_id && body.guild_scheduled_event_id && isRecord(body.elements) && mode() !== "failed" ? noContent() : fail(400, 50035, "Invalid report") },
  { method: "GET", pattern: /^\/reporting\/menu\/guild$/, handler: () => ok({ root_node_id: 0, success_node_id: 9, version: 1, variant: "offline", language: "en", nodes: {
    0: { id: 0, header: "Report Server", elements: [{ type: "guild_preview" }], children: [["Spam or scam", 1], ["Harmful or illegal content", 1]] },
    1: { id: 1, header: "Review your report", elements: [{ type: "guild_preview" }, { type: "breadcrumbs" }], button: { type: "submit" } },
    9: { id: 9, header: "Report Submitted", subheader: "Thanks for helping make Discord safer.", elements: [{ type: "success" }], button: { type: "done" } },
  } } satisfies ReportMenu) },
  { method: "POST", pattern: /^\/reporting\/guild$/, handler: ({ body }, state) =>
    [...state.guildOf.values()].some((guild) => guild.id === body.guild_id) && isRecord(body.elements) && mode() !== "failed" ? noContent() : fail(400, 50035, "Invalid report") },
  { method: "GET", pattern: /^\/reporting\/menu\/(user|widget)$/, handler: ({ params }) => ok({
    root_node_id: 0, success_node_id: 9, version: 1, variant: "offline", language: "en", nodes: {
      0: { id: 0, header: params[0] === "widget" ? "Report Widget" : "Report User Profile", elements: [{ type: `${params[0]}_preview` }], children: [["Inappropriate profile content", 1], ["Impersonation", 1]] },
      1: { id: 1, header: "Review your report", elements: [{ type: "breadcrumbs" }], button: { type: "submit" } },
      9: { id: 9, header: "Report Submitted", subheader: "Thanks for helping make Discord safer.", elements: [{ type: "success" }], button: { type: "done" } },
    } } satisfies ReportMenu) },
  { method: "POST", pattern: /^\/reporting\/(user|widget)$/, handler: ({ body, params }) =>
    body.name === params[0] && body.user_id && (params[0] === "user" || body.widget_id) && isRecord(body.elements) && mode() !== "failed" ? noContent() : fail(400, 50035, "Invalid report") },
  { method: "GET", pattern: /^\/reporting\/menu\/report_to_mod_message$/, handler: () => ok({ root_node_id: 0, success_node_id: 9, version: 1, variant: "offline", language: "en", nodes: {
    0: { id: 0, header: "Flag to Mods", elements: [{ type: "message_preview" }], button: { type: "submit" } },
    9: { id: 9, header: "Message Flagged", elements: [{ type: "success" }], button: { type: "done" } },
  } } satisfies ReportMenu) },
  { method: "POST", pattern: /^\/channels\/(\d+)\/(\d+)\/mod-report$/, handler: ({ params }, state) =>
    state.guildOf.get(params[0])?.properties.moderator_reporting?.moderator_reporting_enabled && findMessage(state, params[0], params[1])
      ? noContent() : fail(403, 50001, "Missing Access") },
  { method: "POST", pattern: /^\/mod-report\/(\d+)\/close$/, handler: ({ params }, state) => state.channels.has(params[0]) ? noContent() : fail(404, 10003, "Unknown Channel") },
  { method: "PUT", pattern: /^\/mod-report\/(\d+)\/reopen$/, handler: ({ params }, state) => {
    const post = state.channels.get(params[0]);
    if (!post?.thread_metadata) return fail(404, 10003, "Unknown Channel");
    post.thread_metadata = { ...post.thread_metadata, archived: false };
    dispatch("THREAD_UPDATE", post);
    return noContent();
  } },
  { method: "POST", pattern: /^\/attachments\/(sender-)?report-false-positive$/, handler: ({ body }) =>
    Array.isArray(body.attachment_ids) ? noContent() : fail(400, 50035, "Invalid report") },
  { method: "GET", pattern: /^\/reporting\/menu\/first_dm$/, handler: ({ query }) => {
    if (mode() === "unavailable") return fail(503, 0, "Unavailable");
    const variant = query.variant?.[0] ?? "spam";
    if (variant !== "spam" && variant !== "_first_dm_ham_v1") return fail(400, 50035, "Invalid variant");
    return ok({ root_node_id: 0, success_node_id: 9, version: 1, variant, language: "en", nodes: {
      0: { id: 0, header: "Report Spam", elements: [{ type: "message_preview" }], button: { type: "submit" } },
      9: { id: 9, header: "Report Submitted", elements: [{ type: "success" }], button: { type: "done" } },
    } } satisfies ReportMenu);
  } },
  { method: "POST", pattern: /^\/reporting\/first_dm$/, handler: ({ body }, state) => {
    const channel = state.channels.get(String(body.channel_id));
    const message = channel && findMessage(state, channel.id, String(body.message_id));
    if (!channel || !isSpamRequest(channel) || !message || message.author.id !== channel.recipient_ids?.[0] || body.name !== "first_dm" ||
      !(body.variant === "spam" || body.variant === "_first_dm_ham_v1") || !isRecord(body.elements) || JSON.stringify(body.breadcrumbs) !== "[0]" ||
      mode() === "failed") return fail(400, 50035, "Invalid report");
    accepted.delete(state);
    return noContent();
  } },
  { method: "GET", pattern: /^\/reporting\/menu\/message$/, handler: ({ query }) => {
    if (mode() === "unavailable") return fail(503, 0, "Unavailable");
    const variant = query.variant?.[0];
    if (variant == null) return ok(reportMenu());
    if (variant !== "safety_alerts_v1" && variant !== "safety_alerts_headless_v1") return fail(400, 50035, "Invalid variant");
    if (mode() === "incompatible") return ok(reportMenu());
    if (variant === "safety_alerts_v1") return ok({ ...reportMenu(), variant });
    return ok({ root_node_id: 0, success_node_id: 9, version: 1, variant, language: "en", nodes: {
      0: { id: 0, elements: [], is_auto_submit: true },
      9: { id: 9, elements: [{ type: "success" }] },
    } } satisfies ReportMenu);
  } },
  { method: "POST", pattern: /^\/reporting\/message$/, handler: ({ body }, state) => {
    const message = findMessage(state, String(body.channel_id), String(body.message_id));
    const path = JSON.stringify(body.breadcrumbs);
    if (!message || accounts.me.id === message.author.id || body.name !== "message" || !isRecord(body.elements) ||
      mode() === "failed") return fail(400, 50035, "Invalid report");
    const headless = body.variant === "safety_alerts_headless_v1";
    if (body.variant !== "offline") {
      const channel = state.channels.get(message.channel_id);
      if ((!headless && body.variant !== "safety_alerts_v1") || channel?.type !== ChannelType.DM ||
        (channel.recipient_ids?.[0] ?? channel.recipients?.[0]?.id) !== message.author.id) return fail(400, 50035, "Invalid report");
    }
    if (headless) {
      if (path !== "[0]" || Object.keys(body.elements).length) return fail(400, 50035, "Invalid report");
      accepted.delete(state);
      return noContent();
    }
    if (!["[0,1,4]", "[0,2,5]", "[0,6]"].includes(path)) return fail(400, 50035, "Invalid report");
    accepted.add(state);
    return noContent();
  } },
  { method: "POST", pattern: /^\/family-center\/share-iar-with-parents$/, handler: ({ body, query }, state) => {
    const family = mockFamilyCenter(state);
    if (Object.keys(body).length || Object.keys(query).length || !accepted.has(state) || family.age !== "teen" || mode() === "no-share" ||
      !family.links.some((link) => link.link_type === LinkType.Parent && link.link_status === LinkStatus.Active)) return fail(403, 50001, "Missing Access");
    if (mode() === "share-failed") return fail(503, 0, "Unavailable");
    accepted.delete(state);
    return noContent();
  } },
];
