import { Button, Modal, Text } from "@/components/common";
import { t } from "@/i18n";
import { useMainActivityStore, type MainActivityLaunch } from "@/stores/actions/mainActivity";
import { openModal } from "@/views/menus/shared";

interface Trace { application: number; frame?: number }
const traces = new WeakMap<MainActivityLaunch, Trace>();

useMainActivityStore.subscribe(({ launch, ready }, previous) => {
  if (!launch) return;
  if (launch !== previous.launch) traces.set(launch, { application: performance.now() });
  const trace = traces.get(launch);
  if (ready && trace && trace.frame == null) trace.frame = performance.now();
});

function Trace({ launch, close }: { launch: MainActivityLaunch; close(): void }) {
  const ready = useMainActivityStore((state) => state.launch === launch && state.ready), trace = traces.get(launch);
  return <Modal title={t("X5yRea")} size="small" onClose={close} footer={<Button fullWidth onClick={close}>{t("cpT0Cq")}</Button>}>
    <Text variant="body-md/normal">{!trace ? t("R1td0S") : !ready || trace.frame == null ? t("BAP3M2") : `${Math.round(trace.frame - trace.application)} ms`}</Text>
  </Modal>;
}

export const openLaunchTrace = (launch: MainActivityLaunch) => { openModal((close) => <Trace launch={launch} close={close} />); };
