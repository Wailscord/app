import { useState } from "react";
import { LinkIcon, TwitterNeutralIcon } from "@/icons";
import { isMock } from "@/platform/native";
import { assetURL } from "@/utils/cdn";
import { connectionMarks, isConnectionProvider, providers, type ConnectionProvider } from "@/views/settings/connectionProviders";

const linkMarks = {
  twitter_legacy: ["0815e2c86f2e0e37.svg"],
  tiktok: ["a303feb844769624.svg", "53641d0496c85aec.svg"],
  instagram: ["c05dded52023ed43.svg"],
};

type Provider = ConnectionProvider | keyof typeof linkMarks;

export function hasProviderMark(type: string): type is Provider {
  return isConnectionProvider(type) || Object.hasOwn(linkMarks, type);
}

export function linkProvider(href: string): Provider | undefined {
  const url = URL.parse(href);
  if (!url || url.protocol !== "https:" || url.port || url.username || url.password) return;
  switch (url.hostname.replace(/^www\./, "")) {
    case "twitch.tv": case "twitch.com": return "twitch";
    case "youtube.com": case "youtu.be": return "youtube";
    case "reddit.com": return "reddit";
    case "facebook.com": return "facebook";
    case "twitter.com": return "twitter_legacy";
    case "x.com": return "twitter";
    case "github.com": return "github";
    case "tiktok.com": return "tiktok";
    case "instagram.com": return "instagram";
    case "letterboxd.com": return "letterboxd";
  }
}

export function ProviderMark({ provider, light, size = 28 }: { provider: Provider; light: boolean; size?: number }) {
  const [dark, bright] = isConnectionProvider(provider) ? connectionMarks[provider] : linkMarks[provider];
  const asset = light && bright ? bright : dark;
  const [failed, setFailed] = useState<string>();
  if (!isMock && failed !== asset) {
    return <img alt="" width={size} height={size} src={assetURL(asset)} onError={() => setFailed(asset)} />;
  }
  const key = provider === "twitter_legacy" ? "twitter" : provider;
  const Icon = provider === "twitter_legacy" ? TwitterNeutralIcon : providers[key][1] ?? LinkIcon;
  return <Icon size="custom" width={size} height={size} color={bright && !light ? "currentColor" : `var(--platform-${key}, currentColor)`} />;
}
