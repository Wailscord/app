import { safeURL } from "@/utils/externalURL";

export interface IncodeVerificationSession {
  api_url: string;
  session_token: string;
  consent_id: string;
  interview_id: string;
  method: 1 | 2;
}

export interface VerificationResponse {
  verification_webview_url?: string;
  verification_vendor_name?: string;
  incode_parameters?: IncodeVerificationSession;
}

export function usesIncodeSDK(vendor: string | number | undefined, enabled: boolean): boolean {
  return enabled && (vendor === 3 || vendor === "INCODE");
}

export function verificationWebviewURL(raw: unknown): string {
  const url = typeof raw === "string" && /^https:\/\/[^/]/i.test(raw) && !raw.includes("\\") && safeURL(raw);
  if (!url || url.username || url.password || url.origin === globalThis.location?.origin ||
    !url.hostname.includes(".") || /(?:\.(?:localhost|local|internal)|\.\d+|\]|\.)$/.test(url.hostname)) {
    throw new Error("Invalid verification webview URL");
  }
  return url.href;
}

export function verificationTarget(response: VerificationResponse, incodeEnabled: boolean): string | IncodeVerificationSession {
  if (!usesIncodeSDK(response.verification_vendor_name, incodeEnabled)) return verificationWebviewURL(response.verification_webview_url);
  const session = response.incode_parameters;
  if (!session || (session.method !== 1 && session.method !== 2) ||
    [session.session_token, session.consent_id, session.interview_id].some((value) => typeof value !== "string" || !value.trim())) {
    throw new Error("Incomplete native verification session");
  }
  return {
    api_url: verificationWebviewURL(session.api_url), method: session.method, session_token: session.session_token,
    consent_id: session.consent_id, interview_id: session.interview_id,
  };
}
