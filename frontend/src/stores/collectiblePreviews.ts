import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { privatePanelSession, type PrivatePanelSession } from "./actions/privatePanelSession";
import { fetchWearables, type WearKind } from "./actions/profileInventory";
import { itemImage, type ShopItem } from "./actions/shop";
import { on } from "./dispatcher";

const sampleSize = 25;
const choices = new Map<WearKind, Promise<ShopItem[]>>();
let session: PrivatePanelSession | undefined;

on(["READY", "AUTH_SESSION_CHANGE", "CONNECTION_CLOSED", "LOGOUT"], () => {
  choices.clear();
  session = undefined;
});

async function readChoices(kind: WearKind) {
  session ??= privatePanelSession(() => true);
  const rows = await fetchWearables(session, kind);
  return rows.flatMap(({ item }) => kind !== 0 || item.asset ? [item] : []);
}

function loadChoices(kind: WearKind) {
  const known = choices.get(kind);
  if (known) return known;
  const loading = readChoices(kind);
  choices.set(kind, loading);
  loading.catch(() => { if (choices.get(kind) === loading) choices.delete(kind); });
  return loading;
}

function sample(items: readonly ShopItem[]) {
  const left = [...items], picked: ShopItem[] = [];
  while (left.length && picked.length < sampleSize) picked.push(...left.splice(Math.floor(Math.random() * left.length), 1));
  return picked;
}

function preload(item: ShopItem | undefined) {
  const src = item && itemImage(item, item.type === 0);
  if (src) new Image().src = src;
}

export function useCollectiblePreview(kind: WearKind, enabled: boolean, interacting: boolean): ShopItem | undefined {
  const [shown, setShown] = useState<ShopItem>();
  const queue = useRef<ShopItem[]>([]), next = useRef(0);
  useEffect(() => {
    if (!enabled) return;
    let mounted = true;
    loadChoices(kind).then((items) => {
      if (!mounted) return;
      queue.current = sample(items);
      next.current = 0;
      preload(queue.current[0]);
    }, () => undefined);
    return () => { mounted = false; queue.current = []; };
  }, [kind, enabled]);
  const advance = useEffectEvent(() => {
    const items = queue.current;
    if (!enabled || !items.length) return;
    setShown(items[next.current]);
    next.current = (next.current + 1) % items.length;
    preload(items[next.current]);
  });
  useLayoutEffect(() => {
    if (!interacting) return;
    advance();
    return () => setShown(undefined);
  }, [interacting]);
  return enabled && interacting ? shown : undefined;
}
