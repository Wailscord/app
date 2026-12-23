import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button, Heading, Modal, Text } from "@/components/common";
import { canOpenGameProfile, type GameRecord } from "@/discord/games";
import { useModalOpen } from "@/components/common/Modal";
import type { MainActivityApplication, MainActivityPrompt } from "@/discord/mainActivity";
import { t } from "@/i18n";
import { proxied } from "@/platform/native";
import { useAppChannelProfileUser } from "@/stores/channelActivity";
import { useCurrentUser } from "@/stores/user";
import { MediaViewer } from "@/views/chat/accessories/media";
import { UserProfileModal } from "@/views/profile/UserProfileModal";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { AppChannelUserCard } from "./AppChannelUserCard";
import { resolveActivityGame, type GameProfilePrompt } from "./gameProfile";

interface Props {
  app: Pick<MainActivityApplication, "id" | "name">;
  dialog: Extract<MainActivityPrompt, { type: "dialog" }>["dialog"];
  answering: boolean;
  decide(approved: boolean): void;
}

interface ReviewProps {
  app: Props["app"];
  answering: boolean;
  onClose(): void;
  footer: ReactNode;
  children: ReactNode;
}

export function AppChannelReview({ app, answering, onClose, footer, children }: ReviewProps) {
  useEffect(() => {
    if (answering) return;
    function visibility() { if (document.hidden) onClose(); }
    visibility();
    document.addEventListener("visibilitychange", visibility);
    return () => document.removeEventListener("visibilitychange", visibility);
  }, [answering, onClose]);
  return <Modal size="small" className="appChannelDialog" dismissable={!answering} onClose={onClose}
    title={<><span className="appChannelDialogTag">{t("9RNkeF")}</span> <bdi>{app.name}</bdi></>}
    subtitle={<>{t("qSHshq")}: <bdi>{app.id}</bdi></>} footer={footer}>{children}</Modal>;
}

export function AppChannelDialog({ app, dialog, answering, decide }: Props) {
  const dismiss = () => decide(false);
  return <AppChannelReview app={app} answering={answering} onClose={dismiss} footer={<>
      {dialog.type === "confirm" && <Button variant="secondary" disabled={answering} onClick={dismiss}>
        <bdi>{dialog.cancel_text ?? t("ETE/oC")}</bdi>
      </Button>}
      <Button submitting={answering} onClick={() => decide(true)}><bdi>{dialog.confirm_text}</bdi></Button>
    </>}>
    <Heading variant="heading-md/semibold"><bdi>{dialog.title}</bdi></Heading>
    {dialog.body && <Text variant="body-md/normal" className="appChannelDialogBody"><bdi>{dialog.body}</bdi></Text>}
  </AppChannelReview>;
}

export interface ViewerProps {
  app: MainActivityApplication;
  answering: boolean;
  onOpen(): Promise<void>;
  onClose(): void;
}

export function useViewerReview({ answering, onOpen, onClose }: ViewerProps, lostAccess: boolean) {
  const modal = useModalOpen();
  const [busy] = useState(modal || document.hidden);
  const privateMode = useStreamerMode(hidePersonalInformation);
  const mounted = useRef<Promise<void> | null>(null);
  const closing = useRef(false);
  const close = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    if (mounted.current) void mounted.current.then(onClose);
    else onClose();
  }, [onClose]);
  const unavailable = busy || privateMode || lostAccess;
  useLayoutEffect(() => {
    if (unavailable && !answering) close();
  }, [unavailable, answering, close]);
  const open = useCallback(() => {
    if (closing.current || mounted.current) return;
    if (document.hidden) close();
    else mounted.current = onOpen();
  }, [close, onOpen]);
  return { close, open, hidden: unavailable || answering };
}

type MediaProps = ViewerProps & Pick<Extract<MainActivityPrompt, { type: "media" }>, "media">;

function AppChannelGallery({ media, onOpen, onClose }: { media: MediaProps["media"]; onOpen(): void; onClose(): void }) {
  const [index, setIndex] = useState(media.starting_index);
  const previews = useMemo(() => media.items.length > 1
    ? media.items.map((item) => item.type === "image" ? proxied(item.url) : undefined) : undefined, [media]);
  useLayoutEffect(() => {
    onOpen();
    function visibility() { if (document.hidden) onClose(); }
    document.addEventListener("visibilitychange", visibility);
    return () => document.removeEventListener("visibilitychange", visibility);
  }, [onOpen, onClose]);
  const { url, type, alt } = media.items[index];
  return <MediaViewer hideMediaOptions onClose={onClose}
    item={{ url, videoSrc: type === "video" ? url : null, description: alt }}
    gallery={previews && { index, previews, onSelect: setIndex }} />;
}

export function AppChannelMedia(props: MediaProps) {
  const { app, answering, media } = props;
  const [viewing, setViewing] = useState(false);
  const { close, open, hidden } = useViewerReview(props, false);
  if (hidden) return null;
  if (viewing) return <AppChannelGallery media={media} onOpen={open} onClose={close} />;

  const videos = media.items.reduce((n, item) => n + Number(item.type === "video"), 0);
  return <AppChannelReview app={app} answering={answering} onClose={close} footer={<>
    <Button variant="secondary" onClick={close}>{t("ETE/oC")}</Button>
    <Button onClick={() => { if (!document.hidden) setViewing(true); }}>{t("e2Ife6")}</Button>
  </>}>
    <Heading variant="heading-md/semibold">Open media from Discord?</Heading>
    <Text className="appChannelDialogBody">{t("BEFwGd")}: {media.items.length - videos} · {t("UPvOia")}: {videos}</Text>
    <Text className="appChannelDialogBody" color="text-subtle">{videos > 0 && "Videos can play automatically. "}The app will know if you open the viewer.</Text>
  </AppChannelReview>;
}

type UserProfilePrompt = Extract<MainActivityPrompt, { type: "profile" }>;

export function AppChannelProfile(props: ViewerProps & Pick<UserProfilePrompt, "userId" | "popout"> & { guildId: string }) {
  const { app, guildId, userId, answering, popout } = props;
  const user = useAppChannelProfileUser(app, guildId, userId);
  const [view, setView] = useState<"card" | "full">();
  const { close, open, hidden } = useViewerReview(props, !!view && !user);
  if (hidden) return null;
  if (view === "card" && popout) return <AppChannelUserCard userId={userId} guildId={guildId} point={popout}
    onOpen={open} onClose={close} expand={() => setView("full")} />;
  if (view === "full") return <UserProfileModal userId={userId} guildId={guildId} onOpen={open} onClose={close} />;

  return <AppChannelReview app={app} answering={answering} onClose={close} footer={<>
    <Button variant="secondary" onClick={close}>{t("ETE/oC")}</Button>
    <Button disabled={!user} onClick={() => { if (!document.hidden) setView(popout ? "card" : "full"); }}>{t("uTre2y")}</Button>
  </>}>
    <Heading variant="heading-md/semibold">{t("CCnxtl")}</Heading>
    <Text className="appChannelDialogBody"><bdi>{user ? `@${user.username}` : t("30mdIx")}</bdi> · <bdi>{userId}</bdi></Text>
    <Text className="appChannelDialogBody" color="text-subtle">{popout ? "The app will know if you open this profile card." : "The app will know if you open this profile."}</Text>
  </AppChannelReview>;
}

interface GameProfileProps extends ViewerProps {
  owner: string;
  prompt: GameProfilePrompt;
  check(): void;
}

export function AppChannelGameProfile(props: GameProfileProps) {
  const { app, answering, owner, prompt, check } = props;
  const user = useCurrentUser();
  const [view, setView] = useState<{ game: GameRecord; Profile: typeof import("../gameProfile").default }>();
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const request = useRef<AbortController | null>(null);
  const { close, open, hidden } = useViewerReview(props,
    user?.id !== owner || !!view && !canOpenGameProfile(view.game, user.nsfw_allowed === true));
  useLayoutEffect(() => () => request.current?.abort(), []);
  function dismiss() {
    request.current?.abort();
    close();
  }
  async function show() {
    if (request.current || document.hidden) return;
    const next = new AbortController();
    request.current = next;
    setLoading(true);
    try {
      const game = await resolveActivityGame(prompt, check, next.signal);
      if (!game) { setFailed(true); return; }
      const { default: Profile } = await import("../gameProfile");
      if (next.signal.aborted) return;
      check();
      setView({ game, Profile });
    } catch {
      if (!next.signal.aborted) setFailed(true);
    } finally {
      if (!next.signal.aborted) {
        request.current = null;
        setLoading(false);
      }
    }
  }
  if (hidden) return null;
  if (view) return <view.Profile owner={owner} gameId={view.game.id} initialGame={view.game} onOpen={open} onClose={close} />;
  return <AppChannelReview app={app} answering={answering} onClose={dismiss} footer={<>
    <Button variant="secondary" onClick={dismiss}>{t("ETE/oC")}</Button>
    <Button submitting={loading} onClick={show}>{t(failed ? "w3ND8L" : "ajHoOr")}</Button>
  </>}>
    <Heading variant="heading-md/semibold">{t("f7aVGn")}</Heading>
    <Text className="appChannelDialogBody">{t(prompt.gameId ? "SVexhg" : "qSHshq")}: <bdi>{prompt.gameId ?? prompt.applicationId}</bdi></Text>
    <Text className="appChannelDialogBody" color="text-subtle">The app will know if you open this game profile.</Text>
    {failed && <Text className="appChannelDialogBody" role="alert" color="text-feedback-critical">{t("F8FvUy")}</Text>}
  </AppChannelReview>;
}
