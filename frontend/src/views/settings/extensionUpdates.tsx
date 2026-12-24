import { useMemo } from "react";
import { create } from "zustand";
import { Badge } from "@/components/common";
import { useContributions } from "@/extensions/registry";
import { ExtensionService } from "@/platform/native";
import type { CatalogEntry } from "@/platform/types";
import { extensionKey, updateFor } from "./extensionForm";

const CHECK_INTERVAL = 6 * 60 * 60 * 1000;

const offerKey = (offer: CatalogEntry) => extensionKey(offer.repo, offer.manifest.id);
const useOffers = create<{ offers: CatalogEntry[] }>(() => ({ offers: [] }));

export function checkExtensionUpdates(): void {
  ExtensionService.updates().then((offers) => useOffers.setState({ offers }),
    (reason: unknown) => console.error("[extensions] update check failed", reason));
}

export function watchExtensionUpdates(): () => void {
  checkExtensionUpdates();
  const timer = window.setInterval(checkExtensionUpdates, CHECK_INTERVAL);
  return () => window.clearInterval(timer);
}

export function useKnownOffers(catalog?: CatalogEntry[]): CatalogEntry[] {
  const offers = useOffers((s) => s.offers);
  return useMemo(() => {
    const listed = new Set(catalog?.map(offerKey));
    return [...catalog ?? [], ...offers.filter((offer) => !listed.has(offerKey(offer)))];
  }, [catalog, offers]);
}

export function useAvailableUpdates(): CatalogEntry[] {
  const extensions = useContributions((s) => s.extensions);
  const offers = useOffers((s) => s.offers);
  return useMemo(() => extensions.flatMap((info) => updateFor(info, offers) ?? []), [extensions, offers]);
}

export function ExtensionUpdatesBadge() {
  const count = useAvailableUpdates().length;
  return count > 0 && <Badge count={count} aria-label={count === 1 ? "1 update" : `${count} updates`} />;
}
