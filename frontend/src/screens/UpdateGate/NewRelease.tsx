import { useState } from "react";
import { Browser } from "@wailsio/runtime";
import { Button, Heading, Text } from "@/components/common";
import { errorText } from "@/platform/native";
import type { AppRelease } from "@/platform/types";
import { useSettingsRuntime } from "@/views/settings/runtime";
import logo from "./logo.svg";
import "./updategate.css";

export function NewRelease({ release, onContinue }: { release: AppRelease; onContinue: () => void }) {
  const current = useSettingsRuntime((s) => s.boot?.build.appVersion);
  const [error, setError] = useState("");
  const download = () => {
    setError("");
    Browser.OpenURL(release.url).catch((reason: unknown) => setError(errorText(reason)));
  };
  return (
    <div className="updateGate">
      <div className="updateGateContent">
        <img className="updateGateLogo" src={logo} alt="" />
        <Heading variant="heading-xl/semibold" level={1} className="updateGateTitle">An update is available</Heading>
        <Text variant="body-md/normal" color="text-muted">Wailscord {release.version} is out. You have {current}.</Text>
        {error && <Text variant="body-sm/normal" color="text-feedback-critical" className="updateGateError" role="alert">{error}</Text>}
        <div className="updateGateButtons">
          <Button variant="secondary" onClick={onContinue}>Not now</Button>
          <Button onClick={download}>{release.direct ? "Download" : "Open download page"}</Button>
        </div>
      </div>
    </div>
  );
}
