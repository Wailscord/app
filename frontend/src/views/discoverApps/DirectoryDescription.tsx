import MarkdownIt from "markdown-it";
import { useMemo } from "react";
import { Text } from "@/components/common/Text";
import type { DirectoryApplication } from "@/discord/appDirectory";
import { renderDocument } from "@/markdown/document";
import { proxied } from "@/platform/native";
import { discordMediaURL } from "@/utils/externalURL";
import { hideInstantInvites, redactInvites, useStreamerMode } from "@/views/settings/streamerMode";
import "@/markdown/markup.css";

const parser = new MarkdownIt({ html: false, linkify: true, typographer: false });
parser.linkify.set({ fuzzyLink: true });
type Entry = NonNullable<DirectoryApplication["directory_entry"]>;

export function DirectoryDescription({ entry }: { entry: Entry }) {
  const hideInvites = useStreamerMode(hideInstantInvites);
  const { detailed_description: text, short_description: summary, carousel_items: items } = entry;
  const content = useMemo(() => text && renderDocument(parser, text, {
    kind: "directory",
    hideInvites,
    image(key, target, alt, title) {
      const media = discordMediaURL(target) ?? discordMediaURL(items?.find((row) => row.type === 1 && row.url === target)?.proxy_url);
      if (!media) return null;
      return <img key={key} src={proxied(media)} alt={alt} title={title || undefined} loading="lazy" referrerPolicy="no-referrer" />;
    },
  }), [text, items, hideInvites]);
  if (!text) return <Text variant="body-md/normal">{hideInvites && summary ? redactInvites(summary) : summary}</Text>;
  return <div className="markup apps-detailedDescription">{content}</div>;
}
