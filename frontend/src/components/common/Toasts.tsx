import { useState } from "react";
import { CircleCheckIcon, CircleErrorIcon } from "@/icons";
import { useContributions, type ToastEntry } from "@/extensions/registry";
import { Layer } from "./layer/Layer";
import { Text } from "./Text";
import { cx } from "./cx";
import "./toast.css";

const KINDS = {
  info: { icon: undefined, color: "var(--icon-default)", className: undefined },
  success: { icon: CircleCheckIcon, color: "var(--icon-feedback-positive)", className: "toastSuccess" },
  error: { icon: CircleErrorIcon, color: "var(--icon-feedback-critical)", className: "toastCritical" },
};

function Toast({ toast }: { toast: ToastEntry }) {
  const { icon, color, className } = KINDS[toast.kind];
  const Icon = icon ?? toast.icon;
  return <div className={cx("toast", className)}>
    {Icon && <Icon size="sm" color={color} />}
    <Text variant="body-md/normal" color="text-strong" lineClamp={4}>{toast.message}</Text>
  </div>;
}

export function Toasts() {
  const current = useContributions((s) => s.toasts.at(0));
  const [shown, setShown] = useState<{ current?: ToastEntry; leaving?: ToastEntry; delayed: boolean }>({ current, delayed: false });
  if (shown.current !== current) setShown({ current, leaving: shown.current ?? shown.leaving, delayed: !!shown.current });
  const { leaving, delayed } = shown;
  return <>
    <div className="hiddenVisually" role={current?.kind === "error" ? "alert" : "status"}>{current?.message}</div>
    {(current || leaving) && <Layer>
      <div className="toastContainer" aria-hidden>
        {leaving && <div key={leaving.key} className="toastSlot toastLeaving" onAnimationEnd={() => setShown((s) => ({ ...s, leaving: undefined }))}>
          <Toast toast={leaving} /></div>}
        {current && <div key={current.key} className={cx("toastSlot toastEntering", delayed && "toastDelayed")}><Toast toast={current} /></div>}
      </div>
    </Layer>}
  </>;
}
