import { useCallback, useEffect, useState } from "react";
import type { CaptchaSolution, DiscordError } from "@/platform/types";
import { Captcha } from "./Captcha";
import type { LoginPrompt } from ".";

interface Verification {
  challenge: DiscordError;
  finish: (solution: CaptchaSolution | null) => void;
}

export function useChallenge(prompt?: LoginPrompt, ticket?: string) {
  const [verification, setVerification] = useState<Verification>();
  useEffect(() => () => verification?.finish(null), [verification]);
  const run = useCallback(async <T extends { captcha?: DiscordError | null }>(
    send: (solution: CaptchaSolution | null) => Promise<T>, signal = prompt?.signal,
  ): Promise<T | undefined> => {
    let solution: CaptchaSolution | null = null;
    for (;;) {
      signal?.throwIfAborted();
      const result = await send(solution);
      signal?.throwIfAborted();
      const challenge = result.captcha;
      if (!challenge) return result;
      solution = await new Promise<CaptchaSolution | null>((finish) => setVerification({ challenge, finish }));
      setVerification(undefined);
      if (!solution) return;
    }
  }, [prompt]);
  const screen = verification ? <Captcha challenge={verification.challenge} loginPrompt={prompt?.id ?? ""} ticket={ticket} signal={prompt?.signal}
    onSolved={verification.finish} onCancel={() => verification.finish(null)} busy={false} /> : null;
  return { run, screen };
}
