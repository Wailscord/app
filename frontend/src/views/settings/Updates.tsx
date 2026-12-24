import { useState } from "react";
import { Button, Text } from "@/components/common";
import { AppService } from "@/platform/native";
import { isAndroid } from "@/platform/phone";
import type { UpdateStatus } from "@/platform/types";
import { formatDate } from "@/utils/dates";
import { Category, Panel, Card, ControlItem, ToggleSetting, UnsupportedNotice } from "./ui";
import { checkExtensionUpdates } from "./extensionUpdates";
import { useHostPreferences } from "./hostPreferences";
import { recordRelease, requiredUpdateMessage, useSettingsRuntime } from "./runtime";
import { ReleaseVersions } from "./ReleaseVersions";
import { hidePersonalInformation, useStreamerMode } from "./streamerMode";

function androidVerdict(status: UpdateStatus | null) {
  if (!status) return "Check whether Discord still accepts this version.";
  if (status.errors?.length) return "Could not confirm that Discord still accepts this version.";
  return requiredUpdateMessage(status) || "Discord still accepts this version.";
}

function ReleaseCheck() {
  const { saved, error, change } = useHostPreferences();
  const version = useSettingsRuntime((s) => s.boot?.build.appVersion);
  const toggle = async (on: boolean) => {
    await change("checkForUpdates", on);
    checkExtensionUpdates();
  };
  return <Category title={`Wailscord ${version ?? ""}`} id="wailscord-release">
    {error && <Text role="alert" color="text-feedback-critical">{error}</Text>}
    {saved && <ToggleSetting title="Check for new versions" value={saved.checkForUpdates} onChange={(on) => void toggle(on)}
      subtitle="Looks on GitHub for new versions of Wailscord and your extensions." />}
  </Category>;
}

export function UpdatesPage() {
  const { boot, update: status } = useSettingsRuntime();
  const hidden = useStreamerMode(hidePersonalInformation);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const check = async () => {
    setChecking(true); setError("");
    try { recordRelease(await AppService.checkUpdates()); }
    catch (err) { setError(err instanceof Error ? err.message : String(err)); }
    finally { setChecking(false); }
  };
  if (isAndroid) return <Panel>
    <ReleaseCheck />
    <Category title="Discord" id="updates" subtitle="Wailscord follows a pinned version of Discord's Android app.">
      <ControlItem title={`Discord for Android ${boot?.build.hostVersion ?? ""}`} description={androidVerdict(status)}
        trailing={<Button variant="brand" size="small" onClick={() => void check()} submitting={checking}>Check now</Button>} />
      {(error || !!status?.errors?.length) && <div role="alert" className="releaseProblems">{error || status?.errors?.join("\n")}</div>}
    </Category>
  </Panel>;
  const details = status?.installed?.problems?.filter((problem) => !status.errors?.includes(problem));
  const required = status && requiredUpdateMessage(status);
  const title = status?.archiveChanges?.length ? "Installed Discord files differ"
    : status?.runtimeChanges ? "Installed Discord runtime differs"
    : status?.hostRepacked ? "Discord replaced the desktop package"
    : status?.moduleChanges?.length ? "Desktop modules changed"
    : status?.level === "host-changed" ? "Discord updated its desktop client"
    : status?.errors?.length ? "Could not confirm compatibility"
    : status ? "No compatibility issues detected" : "Client compatibility";
  return <Panel>
    <ReleaseCheck />
    <Category title="Discord" id="updates" subtitle="Wailscord follows a pinned version of the official Discord client.">
      <ControlItem title={title} description={status?.checkedAt ? `Last checked ${formatDate(status.checkedAt, "L LTS")}` : "Check for the latest upstream release."} trailing={<Button variant="brand" size="small" onClick={() => void check()} submitting={checking}>Check now</Button>} />
      {error && <Text color="text-feedback-critical" role="alert">{hidden ? "Could not check for Discord updates." : error}</Text>}
      {status?.errors?.length ? <div role="alert" className="releaseProblems">
        {hidden ? "Could not check every update source." : status.errors.join("\n")}
      </div> : null}
      {details?.length ? <div role="alert" className="releaseProblems">
        {hidden ? "Could not read all installed versions." : details.join("\n")}
      </div> : null}
      {required && <Text variant="body-sm/semibold" color="text-feedback-critical" role="alert">{required}</Text>}
      {status && <ReleaseVersions status={status} />}
      <UnsupportedNotice>Wailscord checks for updates before sign-in. A new release may reach your installed app before it appears in the public feed. Wailscord never installs updates automatically.</UnsupportedNotice>
      <Card header={<Text variant="body-md/semibold" color="text-strong">Supported client</Text>}>
        <BuildRow label="Release" value={boot?.build.releaseChannel} />
        {!status && <>
          <BuildRow label="Desktop host" value={boot?.build.hostVersion} />
          <BuildRow label="Native build" value={boot?.build.nativeBuildNumber} />
        </>}
        {status?.pinned.hostSHA256 && <BuildRow label="Host SHA-256" value={status.pinned.hostSHA256} />}
        {Object.entries(status?.pinned.archives ?? {}).map(([name, hash]) => <BuildRow key={name} label={`${name} SHA-256`} value={hash} />)}
        <BuildRow label="Web build" value={boot?.build.clientBuildNumber} />
        <BuildRow label="Web version" value={boot?.build.webVersionHash} />
        <BuildRow label="Electron" value={boot?.build.electronVersion} />
        <BuildRow label="Chromium" value={boot?.build.chromeVersion} />
      </Card>
      {status?.pinned.hostSHA256 && <Card header={<Text variant="body-md/semibold" color="text-strong">Public release</Text>}>
        <BuildRow label="Host SHA-256" value={status.latestHostSHA256} />
      </Card>}
    </Category>
    <Category title="Installed official client" id="official-client">
      {status?.installed ? <Card>
        {!hidden && <BuildRow label="Location" value={status.installed.root} />}
        {Object.entries(status.installed.archives ?? {}).map(([name, hash]) => <BuildRow key={name} label={`${name} SHA-256`} value={hash} />)}
        <BuildRow label="Release channel" value={status.installed.releaseChannel} />
        <BuildRow label="Electron" value={status.installed.electronVersion} />
        <BuildRow label="Chromium" value={status.installed.chromeVersion} />
        <BuildRow label="Cached manifest host" value={status.installed.latestHostVersion} />
        <BuildRow label="Cached manifest native build" value={status.installed.nativeBuildNumber} />
      </Card> : <Text variant="body-sm/normal" color="text-subtle">{status?.installedHidden
        ? "Your system doesn't let Wailscord read Discord's files, so it can't tell which version of Discord you have."
        : "Wailscord didn't find Discord on this device."}</Text>}
    </Category>
  </Panel>;
}

function BuildRow({ label, value }: { label: string; value?: string | number }) {
  return <div className="settingsBuildRow"><Text variant="body-sm/medium" color="text-strong">{label}</Text><Text variant="body-sm/normal" color="text-subtle">{value || "Not available"}</Text></div>;
}
