import { useEffect, useRef } from "react";
import { AppService } from "@/platform/native";
import type { CaptchaSolution, LoginResult } from "@/platform/types";
import { MFAForm } from "@/views/authentication/MFAForm";
import { useChallenge } from "./challenge";
import type { LoginPrompt } from ".";

export interface MFAProps {
  prompt?: LoginPrompt;
  ticket: string;
  methods: string[];
  hidePhone: boolean;
  submit?: (method: string, code: string, solution: CaptchaSolution | null) => Promise<LoginResult>;
  onResult: (result: LoginResult) => void;
  onBack: () => void;
}

export function MFA({ ticket, prompt, methods, hidePhone, submit, onResult, onBack }: MFAProps) {
  const challenge = useChallenge(prompt, ticket);
  const delivery = useRef<AbortController | null>(null);
  useEffect(() => () => delivery.current?.abort(), []);

  async function verify(method: string, data: string) {
    const result = await challenge.run((solution) => submit ? submit(method, data, solution)
      : AppService.submitMFA(ticket, method, data, prompt?.id, solution));
    if (!result) return;
    if (result.done || result.mfa || result.status) return onResult(result);
    throw new Error(result.error ?? Object.values(result.fieldErrors ?? {}).at(0));
  }
  async function sendSMS() {
    const controller = new AbortController();
    delivery.current = controller;
    const signal = prompt ? AbortSignal.any([prompt.signal, controller.signal]) : controller.signal;
    try {
      const result = await challenge.run((solution) => AppService.sendMFASMS(ticket, prompt?.id ?? "", solution, signal), signal);
      if (!result) throw new DOMException("SMS delivery cancelled", "AbortError");
      return result.phone;
    } finally { delivery.current = null; }
  }

  return <>
    <div hidden={!!challenge.screen}>
      <MFAForm key={ticket} methods={methods} signal={prompt?.signal} verify={verify} hidePhone={hidePhone} sendSMS={sendSMS}
        cancel={async () => {
          delivery.current?.abort();
          await AppService.cancelMFA(ticket, prompt?.id);
          if (!prompt?.signal.aborted) onBack();
        }} />
    </div>
    {challenge.screen}
  </>;
}
