import { useRef, type ReactNode } from "react";
import { Button, DiscoveryCoachmark, Text, Tooltip } from "@/components/common";
import type { Channel } from "@/discord/types";
import { t, tx } from "@/i18n";
import { RefreshIcon } from "@/icons";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent } from "@/stores/discovery";
import { applicationIconURL } from "@/utils/cdn";
import { useMessageApplication } from "@/views/chat/accessories/AppDirectoryEmbeds";
import { helpLink } from "@/views/settings/DataUsage";

export function LinkedChannel({ channel, children }: { channel: Channel; children: ReactNode }) {
  const id = channel.linked_lobby?.application_id;
  return id ? <Linked key={id} applicationId={id}>{children}</Linked> : children;
}

export function LinkedTopic({ applicationId }: { applicationId: string }) {
  const app = useMessageApplication(applicationId);
  if (!app) return null;
  return <div className="linkedTopic"><RefreshIcon size="xs" /><Text variant="body-sm/normal">
    {tx("Ud5ryv", { applicationName: app.name, helpdeskArticle: "29216887858967", $link: helpLink, separatorHook: (children, key) => <span key={key}>{children}</span> })}
  </Text></div>;
}

function Linked({ applicationId, children }: { applicationId: string; children: ReactNode }) {
  const app = useMessageApplication(applicationId);
  const target = useRef<HTMLDivElement>(null);
  const teaching = useDiscoveryContent(DiscoveryContent.CHANNEL_LINKED_LOBBY_EDUCATION_TOOLTIP, !!app);
  const dismiss = () => void dismissDiscoveryContent(DiscoveryContent.CHANNEL_LINKED_LOBBY_EDUCATION_TOOLTIP).catch(() => undefined);
  if (!app) return children;
  return <>
    <Tooltip position="bottom" labelChild={false} text={teaching ? null : t("XJVlf/")}><div ref={target} className="linkedChannel">
      {children}<span className="divider" aria-hidden />
      {app.icon && <img alt="" width={14} height={14} src={applicationIconURL(app.id, app.icon, 28)} />}
      <Text tag="span" variant="body-sm/medium" color="text-strong" lineClamp={1}>{app.name}</Text>
    </div></Tooltip>
    <DiscoveryCoachmark target={target} shown={teaching} position="bottom" title={t("YIVr4B")} onClose={dismiss}
      body={tx("w8VWRT", { helpdeskArticle: "29216887858967", $link: helpLink })} actions={<Button size="small" onClick={dismiss}>{t("NX+WJN")}</Button>} />
  </>;
}
