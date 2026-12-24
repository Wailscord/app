import { useState } from "react";
import { Button, Checkbox, Heading, Text } from "@/components/common";
import { WarningIcon } from "@/icons";
import { AppService, proxied } from "@/platform/native";
import { needsReleaseWarning, recordRelease, requiredUpdateMessage } from "@/views/settings/runtime";
import { ReleaseVersions } from "@/views/settings/ReleaseVersions";
import { isAndroid } from "@/platform/phone";
import type { BootInfo, UpdateStatus } from "@/platform/types";
import "./updategate.css";

const ILLUSTRATION = "https://discord.com/assets/9afc0a2d5f56c719.svg";

export interface UpdateGateProps {
  status: UpdateStatus;
  onContinue: (info: BootInfo) => void;
}

function GateHeading({ status, current }: { status: UpdateStatus; current: boolean }) {
  const unknown = status.level === "none" && !current;
  const title = unknown ? "Could not confirm compatibility" : current ? "Wailscord is up to date" :
    status.archiveChanges?.length ? "Installed Discord files differ" :
    status.runtimeChanges ? "Installed Discord runtime differs" :
    status.hostRepacked ? "Discord replaced the desktop package" :
    status.moduleChanges?.length ? "Discord updated its desktop modules" : `Discord updated its ${isAndroid ? "Android app" : "desktop client"}`;
  const subtitle = unknown ? "Wailscord couldn't finish checking Discord. Try again before signing in." :
    current ? "Wailscord found no changes that require confirmation." :
    status.runtimeChanges ? `The highlighted versions differ from the ones Wailscord supports for Discord ${status.pinned.hostVersion}.` :
    status.archiveChanges?.length ? `The highlighted hashes don't match the supported release of Discord ${status.pinned.hostVersion}.` :
    status.hostRepacked ? `Version ${status.latestHost} now has a different SHA-256 hash.` :
    "Wailscord supports a different version of Discord.";
  return <>
    <Heading variant="heading-xl/semibold" level={1} className="updateGateTitle">{title}</Heading>
    <Text variant="body-md/normal" color="text-muted" className="updateGateSubtitle">{subtitle}</Text>
  </>;
}

export default function UpdateGate({ status, onContinue }: UpdateGateProps) {
  const [checking, setChecking] = useState(false);
  const [continuing, setContinuing] = useState(false);
  const [ignore, setIgnore] = useState(false);
  const [error, setError] = useState<string>();
  const problem = error ?? status.errors?.join("\n");

  const host = status.level === "host-changed";
  const required = requiredUpdateMessage(status);
  const current = !needsReleaseWarning(status);
  const check = async () => {
    setChecking(true);
    setError(undefined);
    try {
      recordRelease(await AppService.checkUpdates());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setChecking(false);
    }
  };
  const proceed = async () => {
    setContinuing(true);
    try {
      onContinue(await (current ? AppService.boot() : AppService.acknowledgeUpdate(status.releaseSince, ignore)));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setContinuing(false);
    }
  };

  return (
    <div className="updateGate" data-level={status.level}>
      <div className="updateGateContent">
        <img className="updateGateIllustration" src={proxied(ILLUSTRATION)} alt="" />
        <GateHeading status={status} current={current} />
        <ReleaseVersions status={status} />
        {!current && (
          <div className={host ? "updateGateNotice critical" : "updateGateNotice"} role="note">
            <WarningIcon size="xs" color="currentColor" className="updateGateNoticeIcon" />
            <Text variant="body-sm/normal" color="text-default">
              {required && `${required} `}
              Discord may restrict accounts using unofficial clients. Some features may stop working after an update.
            </Text>
          </div>
        )}
        {!current && host && (
          <Checkbox className="updateGateIgnore" checked={ignore} disabled={continuing} onChange={setIgnore}>
            Do not alert again for this version
          </Checkbox>
        )}
        {problem && (
          <Text variant="body-sm/normal" color="text-feedback-critical" className="updateGateError" role="alert">
            {problem}
          </Text>
        )}
        <div className="updateGateButtons">
          <Button variant="secondary" onClick={() => void AppService.quit().catch((err: Error) => setError(err.message))}>
            Quit
          </Button>
          <Button variant="secondary" disabled={continuing} submitting={checking} onClick={() => void check()}>
            Check again
          </Button>
          <Button variant={host && !current ? "danger" : "brand"} disabled={checking} submitting={continuing} onClick={() => void proceed()}>
            {current ? "Continue" : "Continue anyway"}
          </Button>
        </div>
      </div>
    </div>
  );
}
