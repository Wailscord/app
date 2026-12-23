import { lazy, Suspense } from "react";
import type { OAuthRequest } from "@/discord/oauthLink";
import { useLurkingStore } from "@/stores/lurking";
import { useUserStore } from "@/stores/user";
import { openModal } from "@/views/menus/shared";
import type { OAuthAnswer } from "./OAuthAuthorize";

const OAuthAuthorize = lazy(() => import("./OAuthAuthorize"));

export function openOAuth(request: OAuthRequest, guildId?: string | null, answer?: OAuthAnswer) {
  const owner = useUserStore.getState().authSession;
  const { connected, generation } = useLurkingStore.getState();
  if (!owner || !connected) return;
  return openModal((close) => <Suspense fallback={null}>
    <OAuthAuthorize request={request} preferredGuildId={guildId} answer={answer} owner={owner} generation={generation} close={close} />
  </Suspense>);
}
