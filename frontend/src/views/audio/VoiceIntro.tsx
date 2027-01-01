import { useState, type RefObject } from "react";
import { AnchoredLayer, Button, Heading, Text } from "@/components/common";
import { t } from "@/i18n";
import { readJSON, writeJSON } from "@/stores/core";
import { useCurrentUser } from "@/stores/user";
import { timestampFromId } from "@/utils/snowflake";

const key = "hotspot:VOICE_PANEL_INTRODUCTION";
const WEEK = 7 * 86_400_000;

export function VoiceIntro({ target }: { target: RefObject<HTMLElement | null> }) {
  const account = useCurrentUser()?.id;
  const [done, setDone] = useState(() => readJSON(key, false));
  if (done || !account || Date.now() - timestampFromId(account) > WEEK) return null;
  return <AnchoredLayer target={target} position="top" align="center" spacing={8}>
    {() => <div className="voiceIntro theme-light" role="dialog" aria-label={t("ba/rL2")}>
      <Heading variant="heading-sm/semibold">{t("ba/rL2")}</Heading>
      <Text variant="body-sm/normal">{t("Ne1Eew")}</Text>
      <Button fullWidth onClick={() => { writeJSON(key, true); setDone(true); }}>{t("shaBeH")}</Button>
    </div>}
  </AnchoredLayer>;
}
