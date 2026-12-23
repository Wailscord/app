import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Anchor, Avatar, Button, Checkbox, Modal, Spinner, Text } from "@/components/common";
import { ApplicationFlag, applicationFlags } from "@/discord/applicationFlags";
import type { ApplicationRecord } from "@/discord/games";
import type { MainActivityApplication, MainActivityPreferences, MainActivityPrompt } from "@/discord/mainActivity";
import { isInRestrictedHours } from "@/discord/restrictedSchedule";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { AppService, errorText, supportsCallWindows } from "@/platform/native";
import { assignedFrame, beginActivityFrame, canLaunchMainActivity, closeMainActivity, registerActivityReady, reloadActivityFrame, setActivityPIP, setActivityPopOut, useMainActivityStore, watchActivityRoute, type MainActivityLaunch } from "@/stores/actions/mainActivity";
import { loadApplication, useApplications } from "@/stores/applications";
import { useAccess } from "@/stores/channelAccess";
import { cloudPlayApplication } from "@/stores/cloudPlay";
import { requireActivitySession, useEmbeddedActivitiesStore } from "@/stores/embeddedActivities";
import { activityShimVersion } from "@/stores/embeddedActivityAccess";
import { startQuestTimer } from "@/stores/questHeartbeat";
import { useRelationshipStore } from "@/stores/relationship";
import { useRestrictedHours } from "@/stores/restrictedHours";
import { markDeveloperActivityUsed } from "@/stores/developerShelf";
import { activityLaunchedBefore, rememberActivityLaunch } from "@/stores/launchedActivities";
import { isApplicationInTestMode, testModeOrigin, useApplicationTestMode } from "@/stores/testMode";
import { getCurrentUser, useCurrentUser, useUserStore } from "@/stores/user";
import { isCompact } from "@/stores/userSettings";
import { applicationIconURL, assetURL } from "@/utils/cdn";
import { NativeOAuthConsentDetails, OAuthReviewButton } from "@/views/connections/OAuthConsent";
import { confirmActivityLink } from "@/views/links/ConfirmExternalLink";
import { getEffectiveTheme, getForcedColors, useLocalPrefs } from "@/views/settings/prefs";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { AppChannelDialog, AppChannelGameProfile, AppChannelMedia, AppChannelProfile, AppChannelReview } from "./AppChannelDialog";
import { AppChannelMenu } from "./AppChannelMenu";
import { AppChannelResourceMenu } from "./AppChannelResourceMenu";
import { activityLaunchError, missingEntryPoint } from "./launchError";
import { MainActivityCommandShare } from "./MainActivityCommandShare";
import { MainActivitySurface } from "./MainActivitySurface";
import { MainActivityImage } from "./MainActivityImage";
import { MainActivityFriendInvite } from "./MainActivityFriendInvite";
import { MainActivityInvite } from "./MainActivityInvite";
import { MainActivityShare } from "./MainActivityShare";
import { sendActivityShare } from "./activityInvite";
import { showCloseError } from "./closeError";
import { ActivityPlayButton, ChannelDisclosure, resolveActivityTarget } from "./ChannelActivityPrompt";
import { confirmActivityAge, imageUploadFile, openActivityPurchase } from "./dialogs";

function preferences(): MainActivityPreferences {
  const root = document.documentElement.classList;
  const local = useLocalPrefs.getState();
  return {
    theme: getEffectiveTheme(), density: root.contains("density-compact") ? "compact" : root.contains("density-cozy") ? "cozy" : "default",
    compact: isCompact(), fontScale: 100 * local.fontSize / 16, reducedMotion: root.contains("reduce-motion"),
    shimV2: activityShimVersion() === "2",
    highContrast: local.highContrastMode, forcedColors: getForcedColors() === "enabled",
    underlineLinks: local.alwaysShowLinkDecorations, hidePersonalInformation: hidePersonalInformation(useStreamerMode.getState()),
  };
}

function requireLaunch(launch: MainActivityLaunch, app?: MainActivityApplication) {
  requireActivitySession(launch, launch.epoch);
  const user = getCurrentUser();
  if (useMainActivityStore.getState().launch !== launch || user?.id !== launch.accountId || isInRestrictedHours(user.restricted_schedule, new Date()) ||
    app && (app.id !== launch.applicationId || !canLaunchMainActivity(app, launch.destination) ||
      launch.cloudPlay !== undefined && cloudPlayApplication(launch.cloudPlay) !== app)) throw new Error("This activity is not available for this account.");
}

interface VoiceFrame { callId: string; grid: boolean; toolbar: HTMLDivElement | null }

export function MainActivityHost({ voice }: { voice?: VoiceFrame }) {
  const launch = useMainActivityStore((s) => s.launch);
  return launch && launch.destination?.voiceCallId === voice?.callId && <Activity key={launch.requestId} launch={launch} voice={voice} />;
}

type PublicActivity = ApplicationRecord & MainActivityApplication;
type ActivityAnswer = boolean | "mounted" | { selection: string };

function completePrompt(id: string, prompt: MainActivityPrompt, answer: ActivityAnswer) {
  if (typeof answer === "object" && prompt.type === "menu" && !document.hidden) {
    return AppService.completeMainActivityMenu(id, prompt.requestId, answer.selection);
  }
  const request = prompt.type === "authorize" ? prompt.consent.id : prompt.requestId;
  return AppService.completeMainActivityConsent(id, request, answer === true && !document.hidden);
}

async function receiveEvents(host: string, launch: MainActivityLaunch, application: PublicActivity, signal: AbortSignal,
  onAudible: (audible: boolean) => void, onPrompt: (prompt?: MainActivityPrompt) => void) {
  while (!signal.aborted) {
    const event = await AppService.nextMainActivityEvent(host, signal);
    signal.throwIfAborted();
    requireLaunch(launch, application);
    if (useMainActivityStore.getState().pip && ("requestId" in event || event.type === "authorize")) {
      closeMainActivity(launch);
      return;
    }
    switch (event.type) {
      case "close":
        closeMainActivity(launch);
        if (event.failure) showCloseError(event.failure.code, event.failure.message);
        return;
      case "ready":
        if (!registerActivityReady(launch, event.room, host)) throw new Error(t("I9hCsP"));
        break;
      case "questTimer": void startQuestTimer(event.questId); break;
      case "expand": setActivityPIP(launch, false); break;
      case "interactivePip": case "passivePip": useMainActivityStore.setState({ interactivePip: event.type === "interactivePip" }); break;
      case "popIn": setActivityPopOut(launch, false); break;
      case "audible": case "silent": onAudible(event.type === "audible"); break;
      case "relaunchApproved":
        if (!document.hidden) reloadActivityFrame(launch, application, "sdk");
        closeMainActivity(launch);
        return;
      case "authorize":
        if (event.consent.application.id !== application.id) throw new Error("The requested application changed.");
        onPrompt(event); break;
      case "purchase":
        if (event.applicationId !== application.id || event.testMode !== isApplicationInTestMode(application.id)) throw new Error(t("omH3bq"));
        onPrompt(event); break;
      case "profile":
      case "gameProfile":
      case "media":
      case "menu":
      case "resourceMenu":
      case "shareContent":
      case "relaunch":
      case "dialog":
        if (!launch.destination?.guildId || !assignedFrame(launch.destination)) throw new Error("This app can’t open a dialog here.");
        onPrompt(event); break;
      case "inviteSent": showToast(t("PuLLzP"), { kind: "success" }); break;
      case "inviteFailed": showToast(t("I9hCsP"), { kind: "error" }); break;
      case "friendInvite":
        if (!useMainActivityStore.getState().room) throw new Error(t("I9hCsP"));
        onPrompt(event); break;
      case "partyInvite":
      case "activityInvite": {
        const dest = launch.destination;
        const party = !dest || dest.appChannel || dest.guildSource;
        if (dest?.voiceCallId || (event.type === "partyInvite" ? !party : party || !dest?.guildId)) {
          throw new Error("This application cannot open this invitation here.");
        }
        onPrompt(event); break;
      }
      case "shareCommand":
      case "shareLink":
      case "shareMoment":
      case "imageUpload":
      case "externalLink": onPrompt(event); break;
      case "resume": onPrompt(); break;
    }
  }
}

async function answerActivityLink(id: string, prompt: Extract<MainActivityPrompt, { type: "externalLink" }>,
  launch: MainActivityLaunch, app: PublicActivity, active: AbortSignal) {
  const destination = await confirmActivityLink(prompt.url, launch.accountId, active);
  if (active.aborted) return;
  requireLaunch(launch, app);
  await AppService.completeMainActivityConsent(id, prompt.requestId, destination === prompt.url && !document.hidden);
}

async function startGuest(launch: MainActivityLaunch, application: PublicActivity, shareReferrer: boolean, signal: AbortSignal) {
  const check = () => { signal.throwIfAborted(); requireLaunch(launch, application); };
  check();
  const confirmAge = application.embedded_activity_config?.requires_age_gate === true && getCurrentUser()?.nsfw_allowed == null;
  if (confirmAge) await confirmActivityAge({ id: application.id, name: application.name, description: application.description ?? "" }, signal);
  check();
  const target = await resolveActivityTarget(launch, application, check);
  check();
  const { customId, referrerId, frameLink } = launch.link;
  if (frameLink && (frameLink.expiresAt <= Date.now() || document.hidden)) throw new DOMException("The app link expired", "AbortError");
  const link = { customId, referrerId: shareReferrer ? referrerId : undefined, frameLink };
  const origin = testModeOrigin(application.id);
  return AppService.startMainActivity(launch.accountId, launch.sessionId, application.id,
    { ...preferences(), testModeOrigin: origin ? new URL(origin).href : undefined, frameRefresh: !origin && beginActivityFrame(launch) },
    confirmAge, link, target, signal);
}

function watchTestMode(launch: MainActivityLaunch, invalidate: () => void) {
  const authorization = isApplicationInTestMode(launch.applicationId) ? useApplicationTestMode.getState().authorizationGeneration : null;
  const origin = testModeOrigin(launch.applicationId);
  return useApplicationTestMode.subscribe(() => {
    if ((isApplicationInTestMode(launch.applicationId) ? useApplicationTestMode.getState().authorizationGeneration : null) !== authorization ||
      testModeOrigin(launch.applicationId) !== origin) invalidate();
  });
}

function watchLaunch(launch: MainActivityLaunch, invalidate: () => void, reviewing: () => boolean) {
  const offTestMode = watchTestMode(launch, invalidate);
  const owner = useUserStore.getState().authSession;
  const cloud = launch.cloudPlay;
  const checkCloud = () => { if (cloud !== undefined && cloudPlayApplication(cloud)?.id !== launch.applicationId) invalidate(); };
  const offCloud = cloud !== undefined ? useApplications.subscribe(checkCloud) : undefined;
  const offUser = useUserStore.subscribe((s) => { if (s.authSession !== owner) invalidate(); else checkCloud(); });
  const offRoute = watchActivityRoute(launch, invalidate, reviewing);
  const offSession = useEmbeddedActivitiesStore.subscribe((s) => {
    if (s.epoch !== launch.epoch || s.accountId !== launch.accountId || s.sessionId !== launch.sessionId) invalidate();
  });
  return () => { offUser(); offRoute(); offSession(); offTestMode(); offCloud?.(); };
}

function useLaunchAccess(launch: MainActivityLaunch, app?: PublicActivity) {
  const user = useCurrentUser();
  useRestrictedHours((s) => s.v);
  const restricted = isInRestrictedHours(user?.restricted_schedule, new Date());
  const eligible = () => !app || canLaunchMainActivity(app, launch.destination);
  const allowed = useAccess(eligible);
  const unblocked = useRelationshipStore(eligible);
  useLayoutEffect(() => {
    if (restricted || user?.id !== launch.accountId || !allowed || !unblocked) closeMainActivity(launch);
  }, [launch, allowed, unblocked, restricted, user?.id]);
}

function useGuestDialog(launch: MainActivityLaunch, app: PublicActivity | undefined, id: string, prompt: MainActivityPrompt | undefined,
  owner: AbortSignal | undefined, current: { current?: MainActivityPrompt }, check: () => void, fail: (reason: unknown) => void) {
  useEffect(() => {
    if (!app || !owner || !prompt || prompt.type !== "externalLink" && prompt.type !== "purchase") return;
    const review = new AbortController();
    const signal = AbortSignal.any([owner, review.signal]);
    const handleError = (reason: unknown) => { if (!owner.aborted && current.current === prompt) fail(reason); };
    if (prompt.type === "externalLink") {
      void answerActivityLink(id, prompt, launch, app, signal).catch((reason: unknown) => { if (!signal.aborted) handleError(reason); });
    } else {
      const { requestId, skuId, testMode } = prompt;
      const verify = () => AppService.checkMainActivityPurchase(id, requestId, signal);
      const target = { application: app, accountId: launch.accountId, skuId, testMode };
      void openActivityPurchase(target, { check, verify, signal }, () => AppService.completeMainActivityPurchase(id, requestId, "opened", []))
        .catch(() => ({ outcome: "failed" as const }))
        .then((result) => {
          if (signal.aborted || current.current !== prompt) return;
          review.abort();
          return AppService.completeMainActivityPurchase(id, requestId, result.outcome, result.outcome === "purchased" ? result.ids : []);
        }).catch(handleError);
    }
    return () => review.abort();
  }, [prompt, app, launch, id, owner]);
}

function useLinkExpiry(launch: MainActivityLaunch, starting: boolean) {
  useEffect(() => {
    const link = launch.link.frameLink;
    if (!link || starting) return;
    const expiry = window.setTimeout(() => closeMainActivity(launch), Math.max(0, link.expiresAt - Date.now()));
    return () => clearTimeout(expiry);
  }, [launch, starting]);
}

async function loadLaunchApplication(launch: MainActivityLaunch, signal: AbortSignal) {
  const dest = launch.destination;
  const app = await loadApplication(launch.applicationId, !!(dest?.appChannel || dest?.voiceCallId || dest?.guildSource || dest?.botId));
  signal.throwIfAborted();
  requireLaunch(launch, app);
  if (launch.link.frameLink && (!app.conjure_project_id || testModeOrigin(app.id))) return;
  return app;
}

const privateAppsArticle = "https://support-dev.discord.com/hc/en-us/articles/21692628851351-Private-Activity-Safety";

function untestedApp(app: PublicActivity) {
  return (applicationFlags(app) & ApplicationFlag.EmbeddedReleased) === 0n && !("is_verified" in app && app.is_verified === true) && !activityLaunchedBefore(app.id);
}

function claimGuest(host: string, launch: MainActivityLaunch, application: PublicActivity, signal: AbortSignal) {
  const stop = () => { void AppService.stopMainActivity(host).catch(() => undefined); };
  if (signal.aborted) { stop(); return false; }
  signal.addEventListener("abort", stop, { once: true });
  requireLaunch(launch, application);
  markDeveloperActivityUsed(application.id);
  rememberActivityLaunch(application.id);
  return true;
}

function useGuestPrompt(launch: MainActivityLaunch, app: PublicActivity | undefined, id: string, grid: boolean,
  controller: RefObject<AbortController | null>, fail: (reason: unknown) => void) {
  const [prompt, setPrompt] = useState<MainActivityPrompt>();
  const [answering, setAnswering] = useState(false);
  const current = useRef<MainActivityPrompt | undefined>(undefined);

  function receive(next?: MainActivityPrompt) {
    current.current = next;
    setPrompt(next);
    setAnswering(false);
  }

  async function decide(answer: ActivityAnswer) {
    if (!app || !prompt || current.current !== prompt || controller.current?.signal.aborted) return;
    if ((grid || prompt.type === "externalLink") && answer !== false) return;
    try {
      requireLaunch(launch, app);
      if (answer === "mounted" && !document.hidden &&
        (prompt.type === "profile" || prompt.type === "gameProfile" || prompt.type === "media" || prompt.type === "resourceMenu")) {
        await AppService.mainActivityViewerMounted(id, prompt.requestId);
        return;
      }
      current.current = undefined;
      setAnswering(true);
      await completePrompt(id, prompt, answer);
    } catch (reason) { fail(reason); }
  }

  function check() {
    if (!prompt || current.current !== prompt || controller.current?.signal.aborted || document.hidden) throw new Error(t("I9hCsP"));
    requireLaunch(launch, app);
  }

  useGuestDialog(launch, app, id, grid ? undefined : prompt, controller.current?.signal, current, check, fail);
  return { prompt, answering, current, receive, decide, check };
}

function useActivity(launch: MainActivityLaunch, grid: boolean) {
  const [app, setApp] = useState<PublicActivity>();
  const [error, setError] = useState<ReactNode>();
  const [starting, setStarting] = useState(false);
  const [id, setId] = useState("");
  const [audible, setAudible] = useState(false);
  const ready = useMainActivityStore((s) => s.ready);
  const controller = useRef<AbortController | null>(null);
  const close = () => closeMainActivity(launch);
  useLaunchAccess(launch, app);

  function fail(reason: unknown, message: ReactNode = errorText(reason)) {
    if (controller.current?.signal.aborted) return;
    controller.current?.abort();
    setError(message);
  }
  const { current: currentPrompt, receive, ...review } = useGuestPrompt(launch, app, id, grid, controller, fail);

  useEffect(() => {
    const request = new AbortController();
    controller.current = request;
    const invalidate = () => { request.abort(); closeMainActivity(launch); };
    const unwatch = watchLaunch(launch, invalidate, () => !!currentPrompt.current);
    void loadLaunchApplication(launch, request.signal).then((record) => {
      if (request.signal.aborted) return;
      if (record) setApp(record);
      else invalidate();
    }).catch((reason: unknown) => { if (!request.signal.aborted) fail(reason); });
    return () => { request.abort(); unwatch(); };
  }, [launch]);

  useLinkExpiry(launch, starting);

  async function play(application: PublicActivity, shareReferrer: boolean) {
    const signal = controller.current?.signal;
    if (!signal || signal.aborted || starting) return;
    setStarting(true);
    let host: string | undefined;
    try {
      host = await startGuest(launch, application, shareReferrer, signal);
      if (!claimGuest(host, launch, application, signal)) return;
      setId(host);
      await receiveEvents(host, launch, application, signal, setAudible, receive);
    } catch (reason) {
      if (signal.aborted) return;
      if (reason instanceof DOMException && reason.name === "AbortError") close();
      else if (host) fail(reason);
      else {
        const message = await missingEntryPoint(application.id) ? t("hXRXfz") : activityLaunchError(reason);
        if (!signal.aborted) fail(reason, message);
      }
    }
  }

  function reload() {
    if (app && !grid && !document.hidden && !currentPrompt.current && !controller.current?.signal.aborted) reloadActivityFrame(launch, app);
  }
  return { app, error, starting, id, ready, audible, close, fail, play, reload, ...review };
}

function LaunchReview({ launch, app, error, close, play }: {
  launch: MainActivityLaunch; app?: PublicActivity; error: ReactNode; close(): void; play(app: PublicActivity, shareReferrer: boolean): Promise<void>;
}) {
  const [shareReferrer, setShareReferrer] = useState(false);
  const untested = !!app && untestedApp(app);
  return <Modal title={untested && !error ? t("06YebE") : app?.name ?? t("RscU7I")} size="small" onClose={close} footer={<>
    <Button variant="secondary" onClick={close}>{t(error ? "WAI6xu" : "ETE/oC")}</Button>
    {app && !error && <ActivityPlayButton launch={launch} app={app} play={() => void play(app, shareReferrer)} />}
  </>}>
    {error ? <Text role="alert" color="text-feedback-critical">{error}</Text> : !app ? <Spinner /> : <div className="mainActivityPrompt">
      <Avatar size={80} src={app.icon ? applicationIconURL(app.id, app.icon) : assetURL("aa9bb230adf0286f.png")} aria-label={app.name} />
      {untested ? <><Text variant="body-sm/normal">{t("s+WDGz", { activityName: app.name })}</Text>
        <Text variant="body-sm/normal"><Anchor href={privateAppsArticle}>{t("E0gf5l")}</Anchor></Text></> :
        <Text>Open <bdi>{app.name}</bdi> from its developer through Discord? You can review any account permissions before granting them.</Text>}
      <ChannelDisclosure launch={launch} app={app} />
      {launch.link.frameLink && <Text variant="body-sm/normal" className="mainActivityLink">
        Launching shares this link code with <bdi>{app.name}</bdi> ({app.id}): <bdi>{launch.link.frameLink.hash}</bdi>
      </Text>}
      {launch.link.customId && <Text variant="body-sm/normal" className="mainActivityLink">
        Playing sends this link code to {app.name}: <bdi>{launch.link.customId}</bdi>
      </Text>}
      {launch.link.referrerId && <Checkbox checked={shareReferrer} onChange={setShareReferrer}>
        Share the referrer ID {launch.link.referrerId} with {app.name}
      </Checkbox>}
    </div>}
  </Modal>;
}

function Activity({ launch, voice }: { launch: MainActivityLaunch; voice?: VoiceFrame }) {
  const pip = useMainActivityStore((s) => s.pip);
  const popOut = useMainActivityStore((s) => s.popOut);
  const room = useMainActivityStore((s) => s.room);
  const grid = !!voice?.grid;
  const { app, error, starting, id, ready, audible, prompt: pending, check, answering, close, fail, play, decide, reload } = useActivity(launch, grid);
  useLayoutEffect(() => {
    if (grid && pending && !answering) void decide(false);
  }, [grid, pending, answering]);
  const prompt = grid ? undefined : pending;
  const consent = prompt?.type === "authorize" ? prompt.consent : undefined;
  if (!app || error || !starting) return <LaunchReview launch={launch} app={app} error={error} close={close} play={play} />;

  return <>
    <MainActivitySurface app={app} room={room} id={id} ready={ready} audible={audible} close={close} fail={fail} covered={!!prompt || grid}
      appChannel={launch.destination?.appChannel} callToolbar={voice?.toolbar} pip={pip} reload={reload} popOut={popOut}
      togglePopOut={ready && (launch.destination?.appChannel || room) && supportsCallWindows() ? () => setActivityPopOut(launch, true) : undefined}
      toggle={ready && !assignedFrame(launch.destination) && !prompt ? () => setActivityPIP(launch, !pip) : undefined}>
      {prompt?.type === "menu" && !answering && <AppChannelMenu key={prompt.requestId} app={app} menu={prompt.menu}
        choose={(selection) => void decide({ selection })} cancel={() => void decide(false)} />}
      {prompt?.type === "resourceMenu" && launch.destination?.guildId && <AppChannelResourceMenu key={prompt.requestId}
        app={app} owner={launch.accountId} guildId={launch.destination.guildId} channelId={launch.destination.channelId} menu={prompt.menu} check={check}
        save={() => AppService.saveMainActivityMenuImage(id, prompt.requestId)} answering={answering}
        onOpen={() => decide("mounted")} onClose={() => void decide(false)} />}
      {prompt?.type === "profile" && launch.destination?.guildId && <AppChannelProfile key={prompt.requestId} app={app} guildId={launch.destination.guildId}
        userId={prompt.userId} popout={prompt.popout} answering={answering} onOpen={() => decide("mounted")} onClose={() => void decide(false)} />}
    </MainActivitySurface>
    {prompt?.type === "relaunch" && <AppChannelReview key={prompt.requestId} app={app} answering={answering} onClose={() => void decide(false)} footer={<>
      <Button variant="secondary" disabled={answering} onClick={() => void decide(false)}>{t("ETE/oC")}</Button>
      <Button submitting={answering} onClick={() => void decide(true)}>{t("kHie4V")}</Button>
    </>}>
      <Text><bdi>{app.name}</bdi> wants to reload. You may lose unsaved changes. You’ll review the app again before it opens.</Text>
    </AppChannelReview>}
    {prompt?.type === "dialog" && <AppChannelDialog key={prompt.requestId} app={app} dialog={prompt.dialog} answering={answering} decide={decide} />}
    {prompt?.type === "media" && <AppChannelMedia key={prompt.requestId} app={app} media={prompt.media}
      answering={answering} onOpen={() => decide("mounted")} onClose={() => void decide(false)} />}
    {prompt?.type === "gameProfile" && <AppChannelGameProfile key={prompt.requestId} app={app} prompt={prompt} check={check}
      owner={launch.accountId} answering={answering} onOpen={() => decide("mounted")} onClose={() => void decide(false)} />}
    {prompt?.type === "friendInvite" && room && <MainActivityFriendInvite key={prompt.requestId} app={app} room={room} prompt={prompt}
      check={check} answering={answering} decide={(approved) => void decide(approved)} />}
    {(prompt?.type === "activityInvite" || prompt?.type === "partyInvite") && !answering &&
      <MainActivityInvite key={prompt.requestId} host={id} launch={launch} app={app} prompt={prompt} check={check} onClose={() => void decide(false)} />}
    {prompt?.type === "imageUpload" && !answering && <MainActivityImage key={prompt.requestId} app={app}
      check={check} onClose={() => void decide(false)} send={async (file, signal) => {
        const image = await imageUploadFile(file, signal);
        check();
        await AppService.uploadMainActivityImage(id, prompt.requestId, image.data, signal);
      }} />}
    {prompt?.type === "shareCommand" && !answering && <MainActivityCommandShare key={prompt.requestId} account={launch.accountId} app={app}
      request={prompt.command} channelId={room?.channelId ?? launch.destination?.channelId} check={check} onClose={(shared) => void decide(shared)} />}
    {(prompt?.type === "shareLink" || prompt?.type === "shareMoment" || prompt?.type === "shareContent") && !answering &&
      <MainActivityShare key={prompt.requestId} launch={launch} app={app} check={check} onClose={(copied) => void decide(copied)}
        send={(row, current, note) => sendActivityShare(id, prompt.requestId, launch.accountId, row, current, note)}
        prompt={prompt.type === "shareLink" ? prompt : prompt.type === "shareMoment"
          ? { ...prompt, preview: (signal: AbortSignal) => AppService.previewMainActivityMoment(id, prompt.requestId, signal) }
          : { ...prompt, preview: (index, signal) => AppService.previewMainActivityAttachment(id, prompt.requestId, index, signal) }} />}
    {consent && <Modal key={consent.id} title={consent.application.name} size="small" className="nativeOAuthConsentModal" dismissable={!answering}
      onClose={() => void decide(false)} footer={<>
        <Button variant="secondary" disabled={answering} onClick={() => void decide(false)}>{t("ETE/oC")}</Button>
        <OAuthReviewButton submitting={answering} onClick={() => void decide(true)}>{t("y+/PE9")}</OAuthReviewButton>
      </>}>
      <NativeOAuthConsentDetails application={consent.application} scopes={consent.scopes} disclosures={consent.disclosures} userInstall={consent.userInstall} />
    </Modal>}
  </>;
}

