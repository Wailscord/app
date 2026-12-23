import { useCallback, useEffect, useRef, useState } from "react";
import { Anchor, Button, Heading, Text } from "@/components/common";
import { t } from "@/i18n";
import { NitroWheelIcon } from "@/icons";
import { openContentLink } from "@/markdown/links";
import { privatePanelSession } from "@/stores/actions/privatePanelSession";
import { useExperimentBucket } from "@/stores/experiments";
import { useCurrentUser } from "@/stores/user";
import { Category } from "./ui";
import "./discordLabs.css";

const support = "https://support.discord.com";

export function useDiscordLabs(): boolean {
  const available = useExperimentBucket("2026-11-discord-labs") === 1;
  return useCurrentUser()?.premium_type === 2 && available;
}

export function DiscordLabs() {
  const active = useRef(true);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  const load = useCallback(async () => {
    setStatus("loading");
    try {
      await privatePanelSession(() => active.current).request("GET", "/users/@me/labs");
      if (active.current) setStatus("ready");
    } catch { if (active.current) setStatus("failed"); }
  }, []);
  useEffect(() => { active.current = true; void load(); return () => { active.current = false; }; }, [load]);
  return <Category id="discord-labs" title={<span className="labsTitle">{t("vErq21")}<NitroWheelIcon size="xs" color="var(--icon-subtle)" aria-hidden /></span>}
    subtitle={<>{t("rSe30i")} <Anchor href={support}>{t("stKnus")}</Anchor></>}>
    {status === "loading" && <Text role="status" variant="body-sm/normal">{t("Z+PXkm")}</Text>}
    {status === "failed" && <div className="labsFailed">
      <Text role="alert" variant="body-sm/normal" color="text-feedback-critical">{t("2GhHam")}</Text>
      <Button size="small" variant="secondary" onClick={() => void load()}>{t("jUHtHd")}</Button>
    </div>}
    {status === "ready" && <div className="labsEmpty">
      <Heading variant="heading-lg/semibold">{t("wgM/is")}</Heading>
      <Text variant="body-sm/normal" color="text-subtle">{t("LXHA/W")}</Text>
      <Button size="small" variant="overlay-primary" onClick={() => openContentLink(support)}>{t("kCs2uw")}</Button>
    </div>}
  </Category>;
}
