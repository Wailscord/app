import { useEffect, useState } from "react";
import { Button, Field, Text, TextInput, Tooltip, useFieldIds } from "@/components/common";
import { InlineNotice } from "@/components/common/InlineNotice";
import { t } from "@/i18n";
import { RetryIcon } from "@/icons";
import { DiscordService, errorText } from "@/platform/native";
import type { ClipLocation } from "@/platform/types";
import { SettingRow } from "@/views/settings/ui";
import { useAutoClips } from "./clipSettings";
import { moveClipGallery, type ClipSession } from "./library";

export function ClipFolder({ owner }: { owner: ClipSession }) {
  const auto = useAutoClips();
  const ids = useFieldIds();
  const [location, setLocation] = useState<ClipLocation>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const title = t(auto ? "DonDIR" : "s4773E");
  useEffect(() => {
    let mounted = true;
    DiscordService.clipLocation(owner.account, owner.session, owner.signal).then((value) => { if (mounted) setLocation(value); },
      (reason: unknown) => { if (mounted && !owner.signal.aborted) setError(errorText(reason)); });
    return () => { mounted = false; };
  }, [owner]);
  async function move(reset: boolean) {
    setBusy(true);
    setError("");
    try {
      const next = await moveClipGallery(owner, reset);
      if (next) setLocation(next);
    } catch (reason) {
      if (!owner.signal.aborted) setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  }
  const folder = location?.folder ?? "";
  return <SettingRow title={title}>
    <Field ids={ids} label={title} description={t(auto ? "qiqPrh" : "svjwGh")}>
      <div className="clipFolder">
        <TextInput id={ids.controlId} readOnly value={folder} aria-label={t("iMONTj", { storageLocation: folder })} />
        {location?.chosen && <Tooltip text={t("Kyk1Tp")}><Button variant="icon-only" icon={RetryIcon} aria-label={t("Kyk1Tp")} disabled={busy} onClick={() => void move(true)} /></Tooltip>}
        <Button variant="secondary" submitting={busy} disabled={!location} onClick={() => void move(false)}>{t("yQAN6B")}</Button>
      </div>
      {error && <Text className="clipFolderNotice" variant="body-sm/normal" color="text-feedback-critical" role="alert">{error}</Text>}
    </Field>
    {location?.missing && <div className="clipFolderNotice"><InlineNotice type="warning">
      This folder isn’t available. Reconnect its disk to see your clips, or choose another folder for new ones.
    </InlineNotice></div>}
  </SettingRow>;
}
