import { challenged, sendInSession, sendRequest } from "@/stores/actions/messages";

export interface ActivityPayment {
  signal: AbortSignal;
  check(): void;
  verify(): Promise<void>;
}

export async function postPayment<T>({ method = "POST", path, body }: { method?: string; path: string; body: unknown }, current: () => void,
  submitting: (pending: boolean) => void, review?: ActivityPayment): Promise<T> {
  const check = () => { current(); review?.check(); };
  const response = await sendInSession(async (proof) => {
    if (review) {
      await review.verify();
      review.signal.throwIfAborted();
      check();
    }
    submitting(true);
    const reply = await sendRequest<T>(method, path, null, body, proof);
    if (challenged(reply)) submitting(false);
    return reply;
  }, check, review?.signal);
  return response.body;
}
