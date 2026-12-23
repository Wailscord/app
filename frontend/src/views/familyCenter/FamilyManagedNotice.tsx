import { Anchor, Text } from "@/components/common";
import { t, TagHandler, tx } from "@/i18n";
import { familyGuardianCount, familyIsManaged, messageFamilyGuardians, useFamilyCenter } from "@/stores/familyCenter";
import { useContributions, showToast } from "@/extensions/registry";
import { useMountedFamilyPanel } from "./shared";

export function FamilyManagedNotice({ billing = false, onRecovered }: { billing?: boolean; onRecovered?: () => void }) {
  const mounted = useMountedFamilyPanel();
  const count = useFamilyCenter(familyGuardianCount);
  const busy = useFamilyCenter((state) => state.busy != null);
  const epoch = useFamilyCenter((state) => state.epoch);
  if (!count && !billing) return null;
  const message = async () => {
    const overlays = billing ? useContributions.getState().modals : [];
    try {
      await messageFamilyGuardians(mounted, () => {
        onRecovered?.();
        for (const modal of overlays) if (modal.ext === "core") modal.close();
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      if (mounted() && epoch === useFamilyCenter.getState().epoch && familyIsManaged()) showToast(t("D1BwNC", { count }), { kind: "error" });
    }
  };
  const link: TagHandler = (content, key) => count ? <Anchor key={key} href="/settings/family-center" target="_self" aria-disabled={busy}
    onClick={(event) => { event.preventDefault(); if (!busy) void message(); }}>{content}</Anchor> : content;
  if (billing) return tx("mv/fF2", { guardianHook: link });
  return <div className="familyManagedNotice">
    <Text variant="body-sm/normal">{tx("i284fU", { count, hook: link })}</Text>
  </div>;
}
