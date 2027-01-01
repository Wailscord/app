import { useEffect, useRef, useState } from "react";
import type { OAuthRequest } from "@/discord/oauthLink";
import { t } from "@/i18n";
import { launch } from "@/markdown/openContentLink";
import { beginOAuth, type AppConsent } from "@/stores/actions/appInstall";
import { useLurkingStore } from "@/stores/lurking";
import { useUserStore } from "@/stores/user";
import { Approve } from "@/views/discoverApps/Install";
import { isSafeExternalURL } from "@/utils/externalURL";
import { OAuthError, OAuthLoading } from "./OAuthStatus";

export type OAuthAnswer = (location?: URL) => void;

const discordPage = (location: URL) => location.origin === "https://discord.com" && location.pathname.startsWith("/oauth2/");

function followRedirect(location: URL) {
  if (discordPage(location)) return false;
  if (!isSafeExternalURL(location)) throw new Error(t("mqn873"));
  launch(location);
  return true;
}

interface Props {
  request: OAuthRequest;
  preferredGuildId?: string | null;
  answer?: OAuthAnswer;
  owner: object;
  generation: number;
  close: () => void;
}

export default function OAuthAuthorize({ request, preferredGuildId, answer, owner, generation, close }: Props) {
  const [consent, setConsent] = useState<AppConsent>();
  const [error, setError] = useState<unknown>();
  const mounted = useRef(false);
  const answered = useRef(false);
  const valid = useUserStore((s) => s.authSession === owner);
  const connected = useLurkingStore((s) => s.connected && s.generation === generation);
  function finish(location?: URL) {
    mounted.current = false;
    if (!answered.current) {
      answered.current = true;
      answer?.(location);
    }
    close();
  }
  const cancel = () => finish();
  useEffect(() => { if (!valid || !connected) cancel(); }, [valid, connected]);
  useEffect(() => {
    let active = true;
    mounted.current = true;
    beginOAuth(request, () => active && mounted.current).then((review) => { if (active) setConsent(review); }, (reason: unknown) => { if (active) setError(reason); });
    return () => { active = mounted.current = false; };
  }, [request]);
  if (!valid || !connected) return null;
  const onClosing = () => { mounted.current = false; };
  if (error) return <OAuthError error={error} close={cancel} />;
  if (!consent) return <OAuthLoading close={cancel} onClosing={onClosing} />;
  function deliver(location: URL) {
    if (!answer) return followRedirect(location);
    finish(location);
    return true;
  }
  return <Approve consent={consent} preferredGuildId={preferredGuildId} close={cancel} onClosing={onClosing} fail={setError}
    answer={{ granted: deliver, denied: (location) => { deliver(location); } }} />;
}
