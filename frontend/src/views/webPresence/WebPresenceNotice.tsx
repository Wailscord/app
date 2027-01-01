import type { ReactNode } from "react";
import { Anchor, Button, Text } from "@/components/common";
import type { Channel } from "@/discord/types";
import { t, tx } from "@/i18n";
import { XSmallIcon } from "@/icons";
import { dismissWebNotice, useWebNotice } from "@/stores/webPresence";
import { discoverableArticle } from "./features";
import "./webPresence.css";

const arrow = "M10.3426 2.92826C9.14163 1.42704 6.85837 1.42704 5.65739 2.92826L0 10L16 10L10.3426 2.92826Z";

export function WebPresenceNotice({ channel, children }: { channel: Channel; children?: ReactNode }) {
  const id = useWebNotice(channel);
  if (!id || channel.thread_metadata?.locked) return children;
  return <div className="webNotice">
    <svg className="webNoticeArrow" aria-hidden width={16} height={10} viewBox="0 0 16 10" fill="none">
      <path d={arrow} fill="var(--background-base-lower)" />
      <path d={arrow} fill="var(--background-feedback-mod-info)" />
      <path d="M0.0546875 10L6.06543 3.1543C7.06567 1.9321 8.93433 1.9321 9.93457 3.1543L15.9453 10" stroke="var(--inlinenotice-border-info)" />
    </svg>
    <Text variant="body-sm/normal">{tx("XRu92R", {
      learnMoreHook: (label, key) => <Anchor key={key} href={`https://support.discord.com/hc/articles/${discoverableArticle}`}>{label}</Anchor>,
    })}</Text>
    <Button size="small" variant="icon-only" icon={XSmallIcon} aria-label={t("WAI6xu")} onClick={() => dismissWebNotice(id)} />
  </div>;
}
