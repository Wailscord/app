import { Anchor, Select, Text } from "@/components/common";
import { t, tx } from "@/i18n";
import { VideoIcon } from "@/icons";
import { useDevices } from "./Devices";

export interface CaptureDevice { video: string; audio: string }

function choices(devices: MediaDeviceInfo[], kind: MediaDeviceKind) {
  const named = devices.filter((device) => device.kind === kind && device.deviceId);
  if (!named.length) return [{ value: "", label: t(kind === "videoinput" ? "F122Gz" : "aYrsiB") }];
  return named.map(({ deviceId, label }) => ({ value: deviceId, label: label || t(kind === "videoinput" ? "F122Gz" : "UTM8VP") }));
}

export function CaptureDeviceFields({ device, change }: { device: CaptureDevice; change(device: CaptureDevice): void }) {
  const { devices } = useDevices();
  if (devices.length && !devices.some(({ kind }) => kind === "videoinput")) return <div className="captureEmpty">
    <VideoIcon size="md" color="var(--icon-muted)" />
    <Text variant="body-lg/medium" color="text-strong">{t("/z3YaZ")}</Text>
    <Text variant="body-sm/medium" color="text-subtle">{t("agwSGA")}</Text>
    <Text variant="body-sm/semibold">{tx("xpVzr3", { helpdeskURL: "https://support.discord.com/hc/articles/360040816151",
      $link: (children, key, url) => <Anchor key={key} href={url}>{children}</Anchor> })}</Text>
  </div>;
  const cameras = choices(devices, "videoinput"), inputs = choices(devices, "audioinput");
  const pick = (options: { value: string }[], value: string) => options.some((option) => option.value === value) ? value : options[0].value;
  return <div className="screenQualityFields body-sm/medium">
    <div>{t("MhJ43A")}
      <Select aria-label={t("MhJ43A")} value={pick(cameras, device.video)} options={cameras} onChange={(video) => change({ ...device, video })} />
    </div>
    <div>{t("YSdHVw")}
      <Select aria-label={t("YSdHVw")} value={pick(inputs, device.audio)} options={inputs} onChange={(audio) => change({ ...device, audio })} />
    </div>
  </div>;
}
