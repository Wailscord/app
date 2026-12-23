import { useLayoutEffect, useRef, useState } from "react";
import { hasNitroPerk } from "@/discord/nitroPerk";
import { t } from "@/i18n";
import { privatePanelSession } from "@/stores/actions/privatePanelSession";
import { getCurrentUser, useCurrentUser, useUserStore } from "@/stores/user";
import { useLurkingStore } from "@/stores/lurking";
import { customAsset, maxAssets, sameChoice, sortedAssets, type Asset, type Background } from "./choices";
import { assetsPath, currentBackground } from "./preference";

function uploadable(data: string) {
  const prefix = /^data:(?:image\/(?:png|jpeg|gif)|video\/mp4);base64,/.exec(data);
  if (!prefix) return false;
  const length = data.length - prefix[0].length;
  const padding = data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0;
  return length > 0 && length % 4 === 0 && length / 4 * 3 - padding <= 10 << 20;
}

export function useBackgroundAssets(selected: Background, select: (value: Background) => void) {
  const me = useCurrentUser();
  const auth = useUserStore(s => s.authSession);
  const connected = useLurkingStore(s => s.connected);
  const generation = useLurkingStore(s => s.generation);
  const granted = hasNitroPerk(me, 12);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  const scope = useRef<ReturnType<typeof privatePanelSession> | undefined>(undefined);
  const writing = useRef(false);
  const choice = useRef(selected);
  useLayoutEffect(() => { choice.current = selected; });
  useLayoutEffect(() => {
    setAssets([]);
    setError("");
    setBusy(false);
    writing.current = false;
    if (!granted || !auth || !connected) return;
    const valid = (): boolean => scope.current === session && hasNitroPerk(getCurrentUser(), 12);
    const session = privatePanelSession(valid);
    scope.current = session;
    setBusy(true);
    queueMicrotask(() => { if (valid()) void load(); });
    async function load() {
      try {
        const data = await session.request("GET", assetsPath);
        if (!valid()) return;
        if (!Array.isArray(data)) throw new Error("Invalid camera inventory");
        setAssets(sortedAssets(data, session.account));
        setBusy(false);
      } catch {
        if (valid()) setError(t("ejrSLe"));
      }
    }
    return () => { scope.current = undefined; };
  }, [auth, connected, generation, granted, me?.id, attempt]);

  function locked(item: Asset) {
    return sameChoice(item, choice.current) || sameChoice(item, currentBackground());
  }
  async function mutate(value: Asset | string) {
    const session = scope.current;
    if (!session || busy || writing.current) return;
    const current = () => scope.current === session && hasNitroPerk(getCurrentUser(), 12);
    writing.current = true;
    setBusy(true);
    setError("");
    try {
      if (typeof value === "string") {
        if (!uploadable(value)) return setError(t("mrlScX"));
        if (assets.length >= maxAssets) return;
        const result = await session.request("POST", assetsPath, { type: 0, asset: value });
        if (!current()) return;
        if (!customAsset(result, session.account)) throw new Error("Invalid background");
        setAssets(sortedAssets([result, ...assets], session.account));
        select(result);
      } else {
        const check = () => {
          if (locked(value) || !assets.includes(value)) throw new DOMException("Active background", "AbortError");
        };
        await session.request("DELETE", `${assetsPath}/${value.id}`, undefined, undefined, check);
        if (current()) setAssets(items => items.filter(item => item.id !== value.id));
      }
    } catch {
      if (current()) setError(t(typeof value === "string" ? "Mt8yDB" : "ejrSLe"));
    } finally {
      if (current()) {
        writing.current = false;
        setBusy(false);
      }
    }
  }
  return { granted, assets, busy: busy || !auth || !connected, error, reload: () => retry(n => n + 1), mutate };
}
