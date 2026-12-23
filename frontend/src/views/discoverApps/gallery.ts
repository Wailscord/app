import type { DirectoryApplication } from "@/discord/appDirectory";
import { discordMediaURL } from "@/utils/externalURL";
import { youTubeLinkId } from "@/views/chat/accessories/playback";

export type DirectorySlide = { kind: "image"; url: string; full: string } | { kind: "youtube"; id: string };

export function directorySlides(app: DirectoryApplication): DirectorySlide[] {
  const slides: DirectorySlide[] = [];
  for (const row of app.directory_entry?.carousel_items ?? []) {
    if (row.type === 1) {
      const url = discordMediaURL(row.proxy_url ?? row.url);
      if (!url) continue;
      const full = new URL(url);
      full.searchParams.delete("width");
      full.searchParams.delete("height");
      full.searchParams.set("size", "2048");
      slides.push({ kind: "image", url, full: full.href });
    } else if (row.type === 2) {
      const id = youTubeLinkId(row.url);
      if (id) slides.push({ kind: "youtube", id });
    }
  }
  return slides;
}
