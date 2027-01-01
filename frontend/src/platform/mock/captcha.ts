import type { DiscordError } from "../types";
import { captchaLease } from "./captchaLease";

export const captchaEnabled = () => new URLSearchParams(globalThis.location?.search).has("captcha");

export const captchaChallenge = (): DiscordError => ({
  captcha_key: ["captcha-required"], captcha_service: "hcaptcha", captcha_sitekey: "offline", captcha_rqtoken: "offline", captcha_session_id: "offline",
});

export function captchaHost() {
  const { origin } = globalThis.location;
  return { id: captchaLease, origin, url: `${origin}/${captchaLease}/index.html` };
}
