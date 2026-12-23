import { Anchor, Text } from "@/components/common";
import { t, tx } from "@/i18n";
import { getUserExperimentBucket, useExperimentStore } from "@/stores/experiments";
import { murmurhash3 } from "@/utils/murmurhash";
import { openAlert } from "@/views/menus/alert";

export const guardArticle = "https://discord.com/blog/a-letter-to-the-discord-community-in-brazil";
const guard = murmurhash3("2026-08-video-guard");

export function videoBlocked() {
  const bucket = getUserExperimentBucket(guard);
  return bucket === 1 || bucket === 2;
}

export const useVideoBlocked = () => useExperimentStore(videoBlocked);

function explain(title: string, body: string) {
  openAlert({ title, body: <>{body}<Text variant="body-sm/normal" color="text-subtle">
    {tx("BPDKoA", { helpdeskArticle: guardArticle, $link: (children, key) => <Anchor key={key} href={guardArticle}>{children}</Anchor> })}
  </Text></> });
}

export const explainScreenGuard = () => explain(t("GFr0GR"), t("OkWAc/"));
export const explainCameraGuard = () => explain(t("8jSzSe"), t("UoW002"));
