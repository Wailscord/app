import { useCallback, useEffect, useRef, useState } from "react";
import { Browser } from "@wailsio/runtime";
import { Button, Heading, Select, Text, Tooltip } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { t } from "@/i18n";
import { CircleInformationIcon } from "@/icons";
import { feedQuery, fetchFeed, fetchShelf, type FeedSort, type ShopBlock } from "@/stores/actions/shop";
import { useDataConsents } from "@/stores/actions/consent";
import { ShopCard, type Selection } from "./ShopCard";
import { useShopRequest } from "./useShopRequest";

const recommendationHelp = "https://support.discord.com/hc/articles/21865322754327";
const extra = 8, shuffled = 44;

interface FeedProps {
  block: ShopBlock; orbs: boolean; visible: number; owned?: Set<string>;
  known: Map<string, Selection>; open(selection: Selection): void;
}

function useFeed({ block, orbs, visible, known }: FeedProps, sort: FeedSort, nonce: number) {
  const listed = (sort === "recommended" ? block.sorted_sku_ids?.recommended : block.sorted_sku_ids?.popular) ?? block.ranked_sku_ids ?? [];
  const query = feedQuery(sort, orbs);
  const ids = query ? "" : listed.slice(0, visible + extra).join();
  const limit = sort === "random" ? shuffled : visible + extra;
  const load = useCallback((signal: AbortSignal) => {
    const order = feedQuery(sort, orbs);
    void nonce;
    if (order) return fetchFeed(order, orbs, limit, signal);
    const wanted = ids.split(",").filter(Boolean);
    return wanted.every((id) => known.has(id)) ? Promise.resolve(wanted.flatMap((id) => known.get(id) ?? [])) : fetchShelf(wanted, signal);
  }, [sort, orbs, limit, ids, known, nonce]);
  const { data, loading, failed } = useShopRequest<Selection[]>(load);
  const key = `${sort}:${nonce}`;
  const [last, setLast] = useState<{ key: string; items: Selection[] }>();
  if (data && (last?.key !== key || last.items !== data)) setLast({ key, items: data });
  return { items: data ?? (last?.key === key ? last.items : undefined), loading, failed };
}

export function ShopFeed(props: FeedProps) {
  const { block, orbs, visible, owned, open } = props;
  const consented = useDataConsents((state) => state.values?.personalization === true);
  const recommended = consented && !!block.sorted_sku_ids?.recommended?.length;
  const [sort, setSort] = useState<FeedSort>(recommended ? "recommended" : "popular");
  const [nonce, setNonce] = useState(0);
  const [announced, setAnnounced] = useState(false);
  const motion = !useReducedMotion();
  const { items, loading, failed } = useFeed(props, sort, nonce);
  const grid = useRef<HTMLDivElement>(null);
  const shuffling = sort === "random" && loading && !items;
  useEffect(() => {
    if (!motion || !items || !grid.current || sort === "popular" && !nonce) return;
    grid.current.animate(sort === "random" ? [{ transform: "rotate(-1deg)", opacity: .4 }, { transform: "none", opacity: 1 }]
      : [{ transform: "translateY(10px)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 250, easing: "ease-out" });
  }, [sort, nonce, !items]);
  const options: { value: FeedSort; label: string }[] = [
    ...(recommended ? [{ value: "recommended", label: t("zPWgFG") } as const] : []),
    { value: "popular", label: t("Y68e5p") }, { value: "recent", label: t("51Bhiz") }, { value: "price_low_to_high", label: t("m8RVU2") },
  ];
  return <section className="shopFeed">
    <header>
      <Heading level={2} variant="heading-lg/semibold">{t(orbs ? "dFgeuZ" : "NSv5KV")}</Heading>
      {recommended && <Tooltip text={t("3taPdj")}><Button variant="icon-only" size="small" icon={CircleInformationIcon} aria-label={t("3taPdj")}
        onClick={() => void Browser.OpenURL(recommendationHelp)} /></Tooltip>}
      <Text variant="body-md/medium">{t("uaX705")}</Text>
      <Select aria-label={t("uaX705")} options={options} value={sort === "random" ? null : sort} fullWidth={false}
        onChange={(value) => { setAnnounced(false); setSort(value); }} />
      <Button variant="secondary" disabled={shuffling} onClick={() => { setAnnounced(true); setSort("random"); setNonce((n) => n + 1); }}>{t("X3tnc4")}</Button>
      <span role="status" aria-live="polite" className="hiddenVisually">{announced && items && sort === "random" ? t("3Pml0e") : ""}</span>
    </header>
    <div className="shop-grid" ref={grid} aria-busy={!items}>
      {items ? items.slice(0, visible).map((entry) => <ShopCard key={entry.product.sku_id} selection={entry} owned={owned} orbs={orbs} open={open} />)
        : failed ? <Text role="alert">{t("F8FvUy")}</Text> : Array.from({ length: 12 }, (_, index) => <div key={index} className="shop-skeleton" />)}
    </div>
  </section>;
}
