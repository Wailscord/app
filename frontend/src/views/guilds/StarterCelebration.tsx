import { useEffect, useState } from "react";
import { Heading, Modal } from "@/components/common";
import { t } from "@/i18n";
import { openModal } from "@/views/menus/shared";
import { fireConfetti } from "@/views/party/confetti";
import "./sidebarProgress.css";

function StarterCelebration({ count, onClose }: { count: number; onClose(): void }) {
  const [done, setDone] = useState(count - 1);
  useEffect(() => {
    const timers = [
      setTimeout(() => setDone(count), 200),
      setTimeout(() => fireConfetti(innerWidth / 2, innerHeight / 2, { count: 25 }), 700),
      setTimeout(onClose, 2000),
    ];
    return () => timers.forEach(clearTimeout);
  }, [count, onClose]);
  const text = t("pGj5u2", { count });
  return <Modal size="small" aria-label={text} onClose={onClose}>
    <div className="starterCelebration">
      <Heading variant="heading-xl/semibold" color="text-strong">{text}</Heading>
      <div className="guideProgress-track" role="progressbar" aria-label={text} aria-valuemin={0} aria-valuemax={count} aria-valuenow={done}>
        <span style={{ width: `${done / count * 100}%` }} />
      </div>
    </div>
  </Modal>;
}

export function openStarterCelebration(count: number) {
  openModal((close) => <StarterCelebration count={count} onClose={close} />);
}
