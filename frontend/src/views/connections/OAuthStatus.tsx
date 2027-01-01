import { useSyncExternalStore } from "react";
import { Button, Heading, Modal, Spinner } from "@/components/common";
import { t } from "@/i18n";
import { OAuthErrorPage } from "@/stores/actions/appInstall";
import { assetURL } from "@/utils";
import { getEffectiveTheme, subscribeAppearance } from "@/views/settings/prefs";
import "./oauthConsent.css";

function OAuthFailure({ message, close }: { message: string; close: () => void }) {
  const light = useSyncExternalStore(subscribeAppearance, getEffectiveTheme) === "light";
  return <Modal aria-label={message} onClose={close}>
    <div className="oauthFailure">
      <img src={assetURL(light ? "b02f7cfc8ed3b51a.svg" : "8fb262894795f907.svg")} alt="" />
      <Heading variant="heading-lg/semibold">{message}</Heading>
    </div>
  </Modal>;
}

export function OAuthError({ error, close }: { error: unknown; close: () => void }) {
  const message = error instanceof Error && error.message ? error.message : t("mqn873");
  if (error instanceof OAuthErrorPage) return <OAuthFailure message={message} close={close} />;
  return <Modal title={t("j2d6Km")} subtitle={message} onClose={close} footer={<Button onClick={close}>{t("cpT0Cq")}</Button>} />;
}

export function OAuthLoading({ close, onClosing }: { close: () => void; onClosing?: () => void }) {
  return <Modal aria-label={t("ZTNur7")} onClose={close} onClosing={onClosing}><div className="oauthLoading"><Spinner /></div></Modal>;
}
