import { useRef, type RefObject } from "react";
import { Browser } from "@wailsio/runtime";
import { Button, DiscoveryCoachmark, Text, TextButton, Tooltip } from "@/components/common";
import type { Channel } from "@/discord/types";
import { t } from "@/i18n";
import { ExperimentalWebIcon } from "@/icons";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent } from "@/stores/discovery";
import { dismissWebNotice, useWebCoachmarkChannel } from "@/stores/webPresence";
import { openSettings } from "@/views/settings/store";
import { discoverableArticle } from "./features";
import "./webPresence.css";

function MemberCoachmark({ channel, target }: { channel: Channel; target: RefObject<HTMLSpanElement | null> }) {
  const id = useWebCoachmarkChannel(channel);
  const shown = useDiscoveryContent(DiscoveryContent.PINOT_MEMBER_COACHMARK, id !== undefined);
  if (!id || !shown) return null;
  function dismiss() {
    void dismissDiscoveryContent(DiscoveryContent.PINOT_MEMBER_COACHMARK).catch(() => undefined);
    if (id) dismissWebNotice(id);
  }
  return <DiscoveryCoachmark shown target={target} position="bottom" align="center" title={t("MrT2mn")} onClose={dismiss}
    badge={<ExperimentalWebIcon size="lg" color="var(--icon-strong)" className="webCoachmarkIcon" aria-hidden />}
    body={<>{t("x9NGts")}<TextButton className="webCoachmarkLink" textVariant="body-sm/normal" onClick={() => openSettings("data-privacy")}>{t("eJZ8MS")}</TextButton></>}
    actions={<Button fullWidth onClick={() => void Browser.OpenURL(`https://support.discord.com/hc/articles/${discoverableArticle}`)}>{t("hvVgAZ")}</Button>} />;
}

export function WebPresenceLabel({ channel }: { channel: Channel }) {
  const label = useRef<HTMLSpanElement>(null);
  return <>
    <span className="webLabelDot" aria-hidden />
    <Tooltip position="bottom" labelChild={false} text={<span className="webLabelTip"><Text tag="span" variant="body-sm/medium">{t("uneDIi")}</Text>
      <Text tag="span" variant="body-sm/normal" color="text-subtle">{t("01KOls")}</Text></span>}>
      <span ref={label} className="webLabel" tabIndex={0}><Text variant="body-sm/medium" color="text-muted">{t("uneDIi")}</Text></span>
    </Tooltip>
    <MemberCoachmark channel={channel} target={label} />
  </>;
}
