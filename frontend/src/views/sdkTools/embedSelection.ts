import { useLayoutEffect, useState } from "react";
import { create } from "zustand";
import { getLocale } from "@/i18n";
import { hasSocialLayerIntegration } from "@/discord/connections";
import { getApplication } from "@/stores/applications";
import { getPath } from "@/router";
import { useLurkingStore } from "@/stores/lurking";
import { currentSDKApplication, useSDKTools } from "@/stores/sdkTools";
import { getSelectedGuildId } from "@/stores/selected";
import { isApplicationInTestMode, useApplicationTestMode } from "@/stores/testMode";
import { useUserStore } from "@/stores/user";
import { storefrontPageForSKU, type CommerceSKU, type Storefront } from "@/views/gameProfile/commerce/data";
import { useCommerceStore } from "@/views/gameProfile/commerce/store";

export const MAX_EMBED_SKUS = 6;

function activeStorefront(applicationId: string) {
  const state = useCommerceStore.getState();
  const preview = state.previewIds.get(applicationId);
  const resource = (preview ? state.previews : state.storefronts).get(applicationId);
  if (resource?.state !== "success" || resource.value?.application_id !== applicationId) return;
  if (preview && (resource.value.id !== preview || !isApplicationInTestMode(applicationId))) return;
  return resource.value;
}

export interface EmbedShare { skus: readonly CommerceSKU[]; url: string; applicationName: string; current: () => boolean }

export function productShare(storefront: Storefront, sku: CommerceSKU): EmbedShare | undefined {
  const id = storefront.application_id;
  const application = getApplication(id);
  if (!application || !hasSocialLayerIntegration(application) || sku.application_id !== id || storefrontPageForSKU(storefront, sku.id) < 0) return;
  const { currentUserId, authSession } = useUserStore.getState();
  const gateway = useLurkingStore.getState();
  const catalog = useCommerceStore.getState();
  const { generation, locale } = catalog;
  const guildId = catalog.config?.value?.storefronts.findLast((entry) => entry.application_id === id)?.guild_id;
  const current = () => {
    const user = useUserStore.getState(), connection = useLurkingStore.getState(), state = useCommerceStore.getState();
    const listing = state.listings.get(sku.id);
    return !!currentUserId && user.currentUserId === currentUserId && user.authSession === authSession &&
      connection.connected && gateway.generation === connection.generation && connection.sessionId === gateway.sessionId &&
      generation === state.generation && locale === getLocale() && getApplication(id) === application &&
      activeStorefront(id) === storefront && listing?.sku === sku && (listing.published !== false || isApplicationInTestMode(id));
  };
  if (!current()) return;
  const slug = sku.slug && /^[a-z0-9_-]+$/i.test(sku.slug) ? sku.slug : undefined;
  const path = guildId ? `/game-shop/${guildId}/${sku.id}${slug ? `/${slug}` : ""}` :
    `/shop?tab=game-shops&applicationId=${id}&skuId=${sku.id}${slug ? `&slug=${slug}` : ""}`;
  return { skus: [sku], applicationName: application.name, url: `https://discord.com${path}`, current };
}

interface Draft { owner: EmbedSelection | null; selected: readonly CommerceSKU[]; share?: EmbedShare }
const useSelection = create<Draft>(() => ({ owner: null, selected: [] }));

export class EmbedSelection {
  private readonly panel = useSDKTools.getState().panel;
  private readonly account = useUserStore.getState().currentUserId;
  private readonly auth = useUserStore.getState().authSession;
  private readonly gateway = useLurkingStore.getState();
  private readonly generation = useCommerceStore.getState().generation;
  private readonly authorization = useApplicationTestMode.getState().authorizationGeneration;
  private readonly testMode: boolean;
  private readonly skuIds = new Set<string>();

  constructor(readonly storefront: Storefront) {
    this.testMode = isApplicationInTestMode(storefront.application_id);
    for (const page of storefront.pages) {
      for (const id of page.sku_ids) this.skuIds.add(id);
      for (const section of page.sections ?? []) for (const id of section.sku_ids) this.skuIds.add(id);
    }
    useSelection.setState({ owner: this, selected: [], share: undefined });
  }

  get draft() {
    const draft = useSelection.getState();
    if (draft.owner === this && this.current(draft.share?.skus ?? draft.selected)) return draft;
  }

  close() {
    if (useSelection.getState().owner === this) useSelection.setState({ owner: null, selected: [], share: undefined });
  }

  private accepts(sku: CommerceSKU) {
    const listing = useCommerceStore.getState().listings.get(sku.id);
    return sku.application_id === this.storefront.application_id && this.skuIds.has(sku.id) && listing?.sku === sku &&
      (this.testMode || listing.published !== false);
  }

  current(skus: readonly CommerceSKU[]) {
    const { application_id: id } = this.storefront;
    const user = useUserStore.getState(), gateway = useLurkingStore.getState(), catalog = useCommerceStore.getState();
    return useSelection.getState().owner === this && useSDKTools.getState().panel === this.panel &&
      !!this.account && user.currentUserId === this.account && user.authSession === this.auth &&
      gateway.connected && gateway.generation === this.gateway.generation && gateway.sessionId === this.gateway.sessionId &&
      this.authorization === useApplicationTestMode.getState().authorizationGeneration && this.testMode === isApplicationInTestMode(id) &&
      catalog.generation === this.generation && catalog.locale === getLocale() && activeStorefront(id) === this.storefront &&
      currentSDKApplication(id)?.id === id && skus.every((sku) => this.accepts(sku));
  }

  choice(sku: CommerceSKU) {
    const state = useSelection.getState();
    if (state.share || !this.current(state.selected) || !this.accepts(sku)) return null;
    const selected = state.selected.includes(sku);
    const disabled = !selected && state.selected.length >= MAX_EMBED_SKUS;
    return { selected, disabled, toggle: () => {
      if (disabled || useSelection.getState() !== state || !this.current(state.selected) || !this.accepts(sku)) return;
      useSelection.setState({ selected: selected ? state.selected.filter((item) => item !== sku) : [...state.selected, sku] });
    } };
  }

  link(skus: readonly CommerceSKU[]) {
    if (!skus.length || skus !== useSelection.getState().selected || !this.current(skus)) return;
    const id = this.storefront.application_id;
    const guild = getSelectedGuildId();
    const guildShop = guild && /^\/channels\/(\d+)\/game-shop(?:[/?]|$)/.exec(getPath())?.[1] === guild &&
      (this.panel?.guildId === guild || useCommerceStore.getState().config?.value?.storefronts.some((shop) => shop.application_id === id && shop.guild_id === guild));
    const url = new URL(guildShop ? `/game-shop/${guild}` : `/shop?tab=game-shops&applicationId=${id}`, "https://discord.com");
    url.searchParams.set("skuIds", skus.map((sku) => sku.id).join(","));
    return url.href;
  }

  share(skus: readonly CommerceSKU[]) {
    const url = this.link(skus);
    const application = currentSDKApplication(this.storefront.application_id);
    if (!url || !application) return;
    const share: EmbedShare = { skus, url, applicationName: application.name, current: () => this.draft?.share === share };
    useSelection.setState({ selected: [], share });
  }
}

export function useEmbedSelection(sku: CommerceSKU | undefined) {
  const { owner } = useSelection();
  return sku && owner ? owner.choice(sku) : null;
}

export function useEmbedBuilder(applicationId: string) {
  useCommerceStore((state) => state.v);
  const storefront = activeStorefront(applicationId);
  const [session, setSession] = useState<EmbedSelection>();
  const state = useSelection();
  useLayoutEffect(() => {
    if (!storefront) return;
    const next = new EmbedSelection(storefront);
    setSession(next);
    return () => next.close();
  }, [storefront]);
  const draft = session?.draft;
  useLayoutEffect(() => {
    if (session && state.owner === session && !draft) session.close();
  }, [session, state, draft]);
  if (session && draft && session.storefront === storefront) return { session, selected: draft.selected, share: draft.share };
}
