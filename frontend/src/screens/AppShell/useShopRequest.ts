import { useEffect, useState } from "react";

type Loader<T> = (signal: AbortSignal) => Promise<T>;

export function useShopRequest<T>(load: Loader<T> | null) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ load: Loader<T>; data?: T; failed?: boolean }>();
  useEffect(() => {
    if (!load) return;
    const controller = new AbortController();
    const { signal } = controller;
    load(signal).then((data) => {
      if (!signal.aborted) setResult({ load, data });
    }, () => {
      if (!signal.aborted) setResult({ load, failed: true });
    });
    return () => controller.abort();
  }, [load, attempt]);
  const current = result?.load === load ? result : undefined;
  return { data: current?.data, failed: current?.failed, loading: !current,
    retry: () => { setResult(undefined); setAttempt((n) => n + 1); } };
}
