import { IllustratedModal } from "@/components/common/IllustratedModal";
import { t } from "@/i18n";
import type { CaptchaSolution, DiscordError } from "@/platform/types";
import { useLurkingStore } from "@/stores/lurking";
import { useUserStore } from "@/stores/user";
import { CaptchaChallenge, captchaGraphic } from "@/screens/Login/Captcha";
import { openModal } from "@/views/menus/shared";
import { afterBatch } from "@/stores/core";
import "./captcha.css";

export function promptForCaptcha(challenge: DiscordError, assertCurrent: () => void, signal?: AbortSignal): Promise<CaptchaSolution> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    assertCurrent();
    let settled = false;
    function cleanup() {
      settled = true;
      signal?.removeEventListener("abort", cancel);
      offSession();
      offUser();
      close();
    }
    function fail(error: unknown) {
      if (settled) return;
      cleanup();
      reject(error);
    }
    function solved(solution: CaptchaSolution) {
      if (settled) return;
      try { assertCurrent(); }
      catch (error) { fail(error); return; }
      cleanup();
      resolve(solution);
    }
    function cancel() { fail(new DOMException("The captcha was canceled", "AbortError")); }
    const close = openModal(() => <IllustratedModal className="captchaModal" title={t("FpoiHe")} subtitle={t("/CidxO")} graphic={captchaGraphic()}
      onClosing={cancel} onClose={cancel}>
      <CaptchaChallenge challenge={challenge} signal={signal} onSolved={solved} busy={false} />
    </IllustratedModal>);
    function checkSession() {
      if (settled) return;
      try { signal?.throwIfAborted(); assertCurrent(); }
      catch (error) { fail(error); }
    }
    const changed = () => afterBatch(checkSession);
    const offSession = useLurkingStore.subscribe(changed);
    const offUser = useUserStore.subscribe(changed);
    signal?.addEventListener("abort", cancel, { once: true });
    checkSession();
  });
}
