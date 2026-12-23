import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Button, EmptyState, Heading, Modal, Text } from "@/components/common";
import { t, tx } from "@/i18n";
import { ChevronLargeRightIcon, LaptopPhoneIcon, MobilePhoneIcon, ScreenIcon, VrHeadsetIcon, WindowTopOutlineIcon, XSmallIcon } from "@/icons";
import { useCurrentUser, useUserStore } from "@/stores";
import { refreshed } from "@/stores/copyRefresh";
import { fetchDevices, logoutDevices, type Device, type DeviceList } from "@/stores/actions/devices";
import { relativeTime } from "@/utils/dates";
import { useSettingsNavigation } from "./navigation";
import { hidePersonalInformation, useStreamerMode } from "./streamerMode";
import { ButtonSetting, Category, ControlItem, Panel } from "./ui";

function useDevices() {
  const hidden = useStreamerMode(hidePersonalInformation);
  const session = useUserStore((s) => s.authSession);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ session: typeof session; list?: DeviceList }>();
  useEffect(() => {
    if (hidden) {
      setResult(undefined);
      return;
    }
    let active = true;
    fetchDevices().then(
      (list) => { if (active) setResult({ session, list }); },
      () => { if (active) setResult({ session }); },
    );
    return () => { active = false; };
  }, [session, revision, hidden]);
  function refresh() {
    setResult(undefined);
    setRevision((n) => n + 1);
  }
  function update(list: DeviceList) {
    setResult({ session: list.session, list });
  }
  return { hidden, result: !hidden && result?.session === session ? result : undefined, refresh, update };
}

export function DeviceSummary() {
  const { navigate } = useSettingsNavigation();
  const { hidden, result } = useDevices();
  const list = result?.list;
  const count = list && list.others.length + Number(!!list.current);
  return <ControlItem role="link" title={t(refreshed("mEndXM", "lZu7HJ"))} onClick={() => navigate("account", null, "devices")}
    leading={<span className="settingsIconDecoration"><WindowTopOutlineIcon size="sm" /></span>}
    trailing={<span className="settingsTrailingRow">
      {!hidden && <Text variant="body-md/medium" color="text-subtle">{count != null ? t("G7zwOk", { count }) : t(result ? "O1iRT8" : "MKDeyL")}</Text>}
      <ChevronLargeRightIcon size="md" />
    </span>} />;
}

function DeviceGroup({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return <div className="accountDeviceGroup" role="group" aria-labelledby={id}>
    <Heading id={id} variant="heading-sm/semibold" color="text-muted">{title}</Heading>
    <ul>{children}</ul>
  </div>;
}

function DeviceRow({ device, logout, current }: { device: Device; logout?: () => void; current?: boolean }) {
  const os = device.os.toLowerCase();
  const Icon = os === "android" || os === "ios" ? MobilePhoneIcon : os === "horizon os" ? VrHeadsetIcon : ScreenIcon;
  const last = device.lastUsed;
  const when = current || last == null ? null : Date.now() - last < 3_600_000 ? t("TXCmfL") : relativeTime(last);
  const name = device.os || t("cDHCNY");
  return <li className="accountDevice">
    <span className="accountDeviceIcon"><Icon size="md" /></span>
    <div>
      <div className="accountDeviceName">
        <Text variant="body-md/semibold" color="text-strong"><bdi>{name}</bdi></Text>
        {device.platform && <>
          <Text variant="body-md/medium" color="text-subtle" aria-hidden>&bull;</Text>
          <Text variant="body-md/medium" color="text-subtle"><bdi>{device.platform}</bdi></Text>
        </>}
      </div>
      {(device.location || when) && <Text variant="body-sm/normal" color="text-muted">
        {device.location && <bdi>{device.location}</bdi>}{device.location && when && <> &middot; </>}{when}
      </Text>}
    </div>
    {logout && <button type="button" className="accountDeviceLogout" aria-label={`${t("E4MJNt")} ${name}`} onClick={logout}>
      <XSmallIcon size="md" />
    </button>}
  </li>;
}

interface LogoutProps {
  list: DeviceList;
  target?: Device;
  cancel: () => void;
  update: (list: DeviceList) => void;
}

function LogoutPrompt({ list, target, cancel, update }: LogoutProps) {
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function confirm() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    try {
      const remaining = await logoutDevices(list, target, controller.signal);
      if (controller.signal.aborted) return;
      update(remaining);
      cancel();
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) setError(t("+gWbn7"));
    } finally {
      request.current = null;
      setBusy(false);
    }
  }
  return <Modal title={target ? t("E4MJNt") : t("cLmmeY")} size="small" dismissable={!busy} onClose={cancel} footer={<>
    <Button variant="secondary" disabled={busy} onClick={cancel}>{t("4gTnU0")}</Button>
    <Button variant="danger" disabled={busy} submitting={busy} onClick={() => void confirm()}>{t("2jxGer")}</Button>
  </>}>
    <DeviceGroup title={t("xx1MWc")}>
      {target ? <DeviceRow device={target} /> : list.others.map((device) => <DeviceRow key={device.hash} device={device} />)}
    </DeviceGroup>
    <Text>{t("OTXyaf")}</Text>
    {error && <Text role="alert" color="text-feedback-critical">{error}</Text>}
  </Modal>;
}

function Devices({ list, refresh, update }: { list: DeviceList; refresh: () => void; update: (list: DeviceList) => void }) {
  const { navigate } = useSettingsNavigation();
  const [target, setTarget] = useState<Device | "all">();
  const mfa = useCurrentUser()?.mfa_enabled;
  const { current, others } = list;
  return <>
    {current ? <DeviceGroup title={t("LLS19o")}><DeviceRow device={current} current /></DeviceGroup>
      : <ButtonSetting title="Can't identify this device" subtitle="Refresh the list before logging out of other devices." label={t("w3ND8L")} onClick={refresh} />}
    {(others.length > 0 || !mfa) && <DeviceGroup title={current ? t("xx1MWc") : t("+1h0k/")}>
      {others.map((device) => <DeviceRow key={device.hash} device={device} logout={current && (() => setTarget(device))} />)}
      {!mfa && <li className="accountDevice">
        <span className="accountDeviceIcon"><LaptopPhoneIcon size="md" color="var(--icon-muted)" /></span>
        <div>
          <Text variant="body-md/semibold" color="text-strong">{t("iUa0sn")}</Text>
          <Text variant="body-sm/normal" color="text-muted">{tx("044+8i", {
            $link: (label, key) => <button key={key} type="button" className="accountSecurityLink anchor anchorUnderlineOnHover wc-focus-ring"
              onClick={() => navigate("account", "password-security")}>{label}</button>,
          })}</Text>
        </div>
      </li>}
    </DeviceGroup>}
    {current && others.length > 0 && <ButtonSetting title={t("Vij32M")} subtitle={t("OTXyaf")} variant="danger" label={t("cLmmeY")} onClick={() => setTarget("all")} />}
    {target && <LogoutPrompt list={list} target={target === "all" ? undefined : target} cancel={() => setTarget(undefined)} update={update} />}
  </>;
}

export function LoggedInDevices() {
  const { navigate } = useSettingsNavigation();
  const { hidden, result, refresh, update } = useDevices();
  if (hidden) return <Panel><EmptyState title={t("Br1ls3")}>
    {t("4nXLnE")}
    <Button className="accountDevicesPrivacy" onClick={() => navigate("appearance", "streamer-mode")}>{t("S5GfOW")}</Button>
  </EmptyState></Panel>;
  return <Panel><Category title={t("mEndXM")} subtitle={t("b7ZpTM")}>
    {!result ? <Text role="status">{t("MKDeyL")}</Text> : result.list ? <Devices list={result.list} refresh={refresh} update={update} />
      : <ButtonSetting title={t("O1iRT8")} label={t("w3ND8L")} onClick={refresh} />}
  </Category></Panel>;
}
