import { useEffect, useRef, useState } from "react";
import { Button, Modal, Spinner, Text } from "@/components/common";
import type { OAuthRequest } from "@/discord/oauthLink";
import { t } from "@/i18n";
import { launch } from "@/markdown/openContentLink";
import { beginOAuth, RestrictedApplicationError, type AppConsent } from "@/stores/actions/appInstall";
import { DiscordAPIError } from "@/stores/actions/messages";
import { useLurkingStore } from "@/stores/lurking";
import { useUserStore } from "@/stores/user";
import { Approve } from "@/views/discoverApps/Install";
import { isSafeExternalURL } from "@/utils/externalURL";

export type OAuthAnswer = (location?: URL) => void;

const discordPage = (location: URL) => location.origin === "https://discord.com" && location.pathname.startsWith("/oauth2/");

function followRedirect(location: URL) {
  if (discordPage(location)) return false;
  if (!isSafeExternalURL(location)) throw new Error(t("mqn873"));
  launch(location);
  return true;
}

export function OAuthError({ error, close }: { error: unknown; close: () => void }) {
  const restricted = error instanceof RestrictedApplicationError;
  const message = restricted ? t("0fc/DG") : error instanceof DiscordAPIError || error instanceof Error && error.message ? error.message : t("mqn873");
  return <Modal title={t(restricted ? "xC8Saf" : "j2d6Km")} size="small" onClose={close} footer={<Button onClick={close}>{t("cpT0Cq")}</Button>}>
    <Text role="alert">{message}</Text>
  </Modal>;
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
  if (!consent) return <Modal aria-label={t("ZTNur7")} size="small" onClose={cancel} onClosing={onClosing}><Spinner /></Modal>;
  function deliver(location: URL) {
    if (!answer) return followRedirect(location);
    finish(location);
    return true;
  }
  return <Approve consent={consent} preferredGuildId={preferredGuildId} close={cancel} onClosing={onClosing} fail={setError}
    answer={{ granted: deliver, denied: (location) => { deliver(location); } }} />;
}
