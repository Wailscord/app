import { useState, type ReactNode } from "react";
import { Button, Modal, Text } from "@/components/common";
import { isActivityRecord, isDiscordActivityMedia, WHITEBOARD_APPLICATION_ID, WHITEBOARD_SCOPES, type ActivityLaunchContext, type EmbeddedActivityApplication } from "@/discord/embeddedActivities";
import { gameIsRestricted } from "@/discord/games";
import type { Channel } from "@/discord/types";
import { t } from "@/i18n";
import { DiscordService } from "@/platform/native";
import { getChannel } from "@/stores/channel";
import { createInvite } from "@/stores/actions/invites";
import { getGuild } from "@/stores/guild";
import { requireActivitySession } from "@/stores/embeddedActivities";
import { getCurrentUser, useUserStore } from "@/stores/user";
import { can } from "@/stores/permission";
import { api, responseInSession } from "@/stores/actions/messages";
import { Permissions } from "@/utils/permissions";
import { ActivityInviteForm } from "@/views/menus/InviteFriends";
import { openModal } from "@/views/menus/shared";
import { NativeOAuthConsentDetails, OAuthReviewButton } from "../connections/OAuthConsent";
import { MainActivityImage } from "./MainActivityImage";
import { MainActivityShare } from "./MainActivityShare";
import { sendWhiteboardMoment } from "./activityInvite";
import type { ActivityPayment } from "../billing/activityPayment";
import type { PurchaseOutcome, PurchaseTarget } from "./purchase";

const supportedScopes: ReadonlySet<string> = new Set(WHITEBOARD_SCOPES);

function dialog<T>(signal: AbortSignal, render: (resolve: (value: T) => void, reject: (error: Error) => void) => (close: () => void) => ReactNode): Promise<T> {
  signal.throwIfAborted();
  return new Promise<T>((resolve, reject) => {
    let close: (() => void) | undefined;
    function settle(value: T | Error, failed: boolean) {
      signal.removeEventListener("abort", abort);
      close?.();
      if (failed) reject(value);
      else resolve(value as T);
    }
    function abort() { settle(new DOMException("Activity closed", "AbortError"), true); }
    close = openModal(render((value) => settle(value, false), (error) => settle(error, true)));
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
  });
}

export async function openActivityPurchase(target: PurchaseTarget, review: ActivityPayment, opened: () => Promise<void>): Promise<PurchaseOutcome> {
  const { ActivityPurchase } = await import("./ActivityPurchase");
  review.signal.throwIfAborted();
  review.check();
  return dialog(review.signal, (finish) => () => <ActivityPurchase target={target} review={review} opened={opened} finish={finish} />);
}

export interface ActivityOAuthRequest {
  clientId: string;
  scopes: readonly string[];
  state: string;
  responseType?: "code";
  integrationType: 0 | 1;
}

function activityCallback(location: string | undefined, request: ActivityOAuthRequest) {
  if (!location) throw new Error("Discord did not complete authorization.");
  const destination = new URL(location), params = destination.searchParams;
  const states = params.getAll("state"), codes = params.getAll("code");
  if (destination.origin !== "https://discord.com" || destination.pathname !== "/oauth2/authorized" || destination.hash ||
    destination.username || destination.password || params.has("error") || states.length > 1 || codes.length > 1 ||
    states.length && states[0] !== request.state || (request.responseType === "code" && (states.length !== 1 || !codes[0]))) {
    throw new Error("Invalid activity authorization response.");
  }
  return request.responseType === "code" ? { code: codes[0] } : {};
}

export async function authorizeActivity(context: Pick<ActivityLaunchContext, "accountId" | "sessionId">, channel: Channel, request: ActivityOAuthRequest, owner: AbortSignal): Promise<{ code?: string }> {
  requireActivitySession(context);
  if (request.clientId !== WHITEBOARD_APPLICATION_ID || !request.scopes.length || request.scopes.some((scope) => !supportedScopes.has(scope)) ||
    new Set(request.scopes).size !== request.scopes.length) throw new Error("This activity requested unsupported account permissions.");
  const query: Record<string, string[]> = { client_id: [request.clientId], scope: [request.scopes.join(" ")], state: [request.state], integration_type: [String(request.integrationType)] };
  if (request.responseType) query.response_type = [request.responseType];
  const [authorization, disclosures] = await Promise.all([
    api<{ application: EmbeddedActivityApplication; user: { id: string } }>("GET", "/oauth2/authorize", undefined, query, undefined, owner),
    api<{ disclosures: number[] }>("GET", `/applications/${request.clientId}/disclosures`, undefined, undefined, undefined, owner),
  ]);
  owner.throwIfAborted();
  requireActivitySession(context);
  const { application } = authorization;
  if (application?.id !== request.clientId || !application.name || authorization.user?.id !== context.accountId ||
    gameIsRestricted(application, getCurrentUser()?.nsfw_allowed === true) || !Array.isArray(disclosures.disclosures) ||
    disclosures.disclosures.some((id) => id !== 1 && id !== 2)) throw new Error("Discord did not return this application's authorization details.");

  const review = new AbortController(), signal = AbortSignal.any([owner, review.signal]);
  const { authSession } = useUserStore.getState();
  const unsubscribe = useUserStore.subscribe((user) => {
    if (user.currentUserId !== context.accountId || user.authSession !== authSession || gameIsRestricted(application, getCurrentUser()?.nsfw_allowed === true)) review.abort();
  });
  let submitted = false;
  try {
    return await dialog<{ code?: string }>(signal, (resolve, reject) => () => <OAuthConsent application={application} scopes={request.scopes}
      disclosures={disclosures.disclosures} userInstall={request.integrationType === 1}
      cancel={() => reject(new DOMException("Authorization canceled", "AbortError"))}
      submit={async () => {
        signal.throwIfAborted();
        requireActivitySession(context);
        if (submitted) return;
        submitted = true;
        const answer = await api<{ location?: string }>("POST", "/oauth2/authorize", {
          authorize: true, integration_type: request.integrationType, permissions: "0",
          location_context: { guild_id: channel.guild_id, channel_id: channel.id, channel_type: channel.type },
        }, query, undefined, signal);
        signal.throwIfAborted();
        requireActivitySession(context);
        const result = activityCallback(answer.location, request);
        await api("POST", `/applications/${request.clientId}/disclosures`, { disclosures: disclosures.disclosures }, undefined, undefined, signal);
        signal.throwIfAborted();
        requireActivitySession(context);
        resolve(result);
      }} />);
  } finally { unsubscribe(); review.abort(); }
}

function OAuthConsent({ application, scopes, disclosures, userInstall, cancel, submit }: {
  application: EmbeddedActivityApplication; scopes: readonly string[]; disclosures: number[]; userInstall: boolean; cancel(): void; submit(): Promise<void>;
}) {
  const [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  async function approve() {
    setBusy(true);
    try { await submit(); }
    catch { setFailed(true); setBusy(false); }
  }
  if (failed) return <Modal title={t("j2d6Km")} size="small" onClose={cancel} footer={<Button onClick={cancel}>{t("cpT0Cq")}</Button>}>
    <Text role="alert">{t("mqn873")}</Text>
  </Modal>;
  return <Modal title={application.name} size="small" className="nativeOAuthConsentModal" onClose={cancel} dismissable={!busy} footer={<>
    <Button variant="secondary" disabled={busy} onClick={cancel}>{t("ETE/oC")}</Button>
    <OAuthReviewButton submitting={busy} onClick={approve}>{t("y+/PE9")}</OAuthReviewButton>
  </>}>
    <NativeOAuthConsentDetails application={application} scopes={scopes} disclosures={disclosures} userInstall={userInstall} />
  </Modal>;
}

export function confirmActivityAge(application: EmbeddedActivityApplication, signal: AbortSignal): Promise<void> {
  return dialog(signal, (resolve, reject) => () => <Modal title={t("SSDPOF")} subtitle={t("OgmIqy", { applicationName: application.name })} size="small"
    onClose={() => reject(new DOMException("Activity age confirmation canceled", "AbortError"))} footer={<>
      <Button variant="secondary" onClick={() => reject(new DOMException("Activity age confirmation declined", "AbortError"))}>{t("hg1uxn")}</Button>
      <Button variant="danger" onClick={() => resolve()}>{t("wVq7uo")}</Button>
    </>} />);
}

export function openActivityInvite(context: ActivityLaunchContext, signal: AbortSignal): Promise<null> {
  const channel = getChannel(context.instance.location.channel_id);
  if (!channel || !can(Permissions.VIEW_CHANNEL | Permissions.CREATE_INSTANT_INVITE, channel)) throw new Error("You cannot invite people to this activity.");
  return dialog(signal, (resolve) => () => <ActivityInvite context={context} channel={channel} signal={signal} close={() => resolve(null)} />);
}

function ActivityInvite({ context, channel, signal, close }: { context: ActivityLaunchContext; channel: Channel; signal: AbortSignal; close(): void }) {
  const guild = getGuild(channel.guild_id);
  if (!guild) return null;
  return <ActivityInviteForm name={context.application.name} guild={guild} channel={channel} onClose={close} create={async (options) => {
    signal.throwIfAborted();
    requireActivitySession(context);
    const { code } = await createInvite(guild.id, channel.id, { ...options, target_type: 2, target_application_id: context.application.id }, "Activity");
    signal.throwIfAborted();
    requireActivitySession(context);
    return code;
  }} />;
}

export async function shareActivityMoment(context: ActivityLaunchContext, lease: string, mediaUrl: string, signal: AbortSignal): Promise<null> {
  const requestId = crypto.randomUUID();
  const review = new AbortController();
  const active = AbortSignal.any([signal, review.signal]);
  function check() {
    active.throwIfAborted();
    requireActivitySession(context);
    if (document.hidden) throw new DOMException("Activity hidden", "AbortError");
  }
  check();
  try {
    return await dialog<null>(active, (resolve) => () => <MainActivityShare app={context.application} launch={context} check={check}
      onClose={() => resolve(null)} send={(row, current) => sendWhiteboardMoment(lease, requestId, context.accountId, row, current, active)}
      prompt={{ type: "shareMoment", requestId, preview: (preview) => DiscordService.previewEmbeddedActivityMoment(
        context.accountId, lease, requestId, mediaUrl, AbortSignal.any([active, preview])) }} />);
  } finally {
    review.abort();
    await DiscordService.closeEmbeddedActivityMoment(context.accountId, lease, requestId);
  }
}

export function imageUploadFile(file: File, signal: AbortSignal): Promise<{ name: string; contentType: string; data: string }> {
  if (!["image/jpeg", "image/png", "image/gif"].includes(file.type) || !file.size) throw new Error("Choose a JPEG, PNG or GIF.");
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    const abort = () => { reader.abort(); reject(new DOMException("Image upload canceled", "AbortError")); };
    reader.onerror = () => { signal.removeEventListener("abort", abort); reject(new Error("The image could not be read.")); };
    reader.onload = () => {
      signal.removeEventListener("abort", abort);
      if (signal.aborted || typeof reader.result !== "string") return reject(new DOMException("Image upload canceled", "AbortError"));
      const comma = reader.result.indexOf(",");
      if (comma < 0) return reject(new Error("The image could not be read."));
      resolve({ name: file.name, contentType: file.type, data: reader.result.slice(comma + 1) });
    };
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
    else reader.readAsDataURL(file);
  });
}

export function chooseActivityImage(context: ActivityLaunchContext, lease: string, signal: AbortSignal): Promise<{ image_url: string }> {
  function check() {
    signal.throwIfAborted();
    requireActivitySession(context);
    if (document.hidden) throw new DOMException("Activity hidden", "AbortError");
  }
  return dialog(signal, (resolve, reject) => () => <MainActivityImage app={context.application} check={check}
    onClose={() => reject(new DOMException("Upload canceled", "AbortError"))} send={async (file, selection) => {
      const active = AbortSignal.any([signal, selection]);
      const upload = await imageUploadFile(file, active);
      upload.name = `image.${file.type.slice(6)}`;
      check();
      const response = await responseInSession(DiscordService.uploadEmbeddedActivityImage(context.accountId, lease,
        context.instance.location.channel_id ?? "", upload, active));
      active.throwIfAborted();
      check();
      const { attachment } = response.body;
      if (!isActivityRecord(attachment) || typeof attachment.url !== "string" || !isDiscordActivityMedia(attachment.url)) {
        throw new Error("Discord did not return an uploaded image.");
      }
      resolve({ image_url: attachment.url });
    }} />);
}
