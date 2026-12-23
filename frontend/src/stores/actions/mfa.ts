import type { APIResponse, MFAStepUpChallenge, MFAStepUpMethod, MFAVerification, MFAVerificationType } from "@/platform/types";
import { useLurkingStore } from "../lurking";
import { checkDowntimeDenial, downtimeLogin } from "../restrictedHours";
import { useUserStore } from "../user";

function verificationType(value: unknown): value is MFAVerificationType {
  return value === "totp" || value === "sms" || value === "backup" || value === "password" || value === "webauthn";
}

function object(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

export function readMFAStepUpChallenge(response: APIResponse): MFAStepUpChallenge | null {
  if (response.status < 400 || !object(response.body) || response.body.code !== 60003) return null;
  const challenge = response.body.mfa;
  if (!object(challenge) || typeof challenge.ticket !== "string" || !challenge.ticket || !Array.isArray(challenge.methods)) return null;
  const methods: MFAStepUpMethod[] = [];
  for (const method of challenge.methods) {
    if (!object(method) || !verificationType(method.type)) continue;
    methods.push(typeof method.challenge === "string" ? { type: method.type, challenge: method.challenge } : { type: method.type });
  }
  return methods.length ? { ticket: challenge.ticket, methods } : null;
}

function verificationError(response: APIResponse): Error | null {
  const body = response.body;
  if (!response.mfaError && (!object(body) || body.code !== 60003 && body.code !== 60008)) return null;
  return new Error(object(body) && typeof body.message === "string" ? body.message : `HTTP ${response.status}`);
}

export async function withMFA<T>(operation: (proof?: MFAVerification) => Promise<APIResponse<T>>, signal?: AbortSignal): Promise<APIResponse<T>> {
  signal?.throwIfAborted();
  const { currentUserId: accountId, authSession } = useUserStore.getState();
  const { generation } = useLurkingStore.getState();
  const current = () => {
    const state = useUserStore.getState();
    return state.currentUserId === accountId && state.authSession === authSession && useLurkingStore.getState().generation === generation;
  };
  const assertCurrent = () => {
    signal?.throwIfAborted();
    if (!current()) throw new DOMException("The Discord session changed", "AbortError");
  };
  const first = await operation();
  assertCurrent();
  const challenge = readMFAStepUpChallenge(first);
  if (!challenge) return first;
  if (accountId == null) throw new DOMException("No authenticated account", "AbortError");

  const controller = new AbortController();
  const lifetime = signal ? AbortSignal.any([controller.signal, signal]) : controller.signal;
  const changed = () => { if (!current()) controller.abort(); };
  const offUser = useUserStore.subscribe(changed);
  const offGateway = useLurkingStore.subscribe(changed);
  try {
    const { promptForMFA } = await import("@/views/authentication/MFAPrompt");
    assertCurrent();
    return await promptForMFA(challenge, async (proof) => {
      assertCurrent();
      lifetime.throwIfAborted();
      if (proof.ticket !== challenge.ticket || !challenge.methods.some((method) => method.type === proof.mfa_type)) {
        throw new Error("This verification method was not offered by Discord");
      }
      const login = downtimeLogin();
      let response = await operation(proof);
      assertCurrent();
      const body = response.body;
      if (response.mfaError && response.status === 400 && object(body) && Array.isArray(body.captcha_key) && body.captcha_key.length) {
        const { promptForCaptcha } = await import("@/views/menus/captcha");
        const captcha = await promptForCaptcha(body, assertCurrent, lifetime);
        lifetime.throwIfAborted();
        assertCurrent();
        response = await operation({ ...proof, captcha });
        assertCurrent();
      }
      const error = verificationError(response);
      if (error) {
        checkDowntimeDenial(login, response);
        throw error;
      }
      return response;
    }, lifetime);
  } finally {
    offUser();
    offGateway();
    controller.abort();
  }
}
