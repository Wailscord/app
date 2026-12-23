import { CircleCheckIcon, CircleErrorIcon, CircleInformationIcon } from "@/icons";
import { useContributions } from "@/extensions/registry";
import { Layer } from "./layer/Layer";
import { Text } from "./Text";
import "./toast.css";

const ICON = {
  info: CircleInformationIcon,
  success: CircleCheckIcon,
  error: CircleErrorIcon,
};
const ICON_COLOR = {
  info: "var(--icon-strong)",
  success: "var(--icon-feedback-positive)",
  error: "var(--icon-feedback-critical)",
};

export function Toasts() {
  const toasts = useContributions((s) => s.toasts);
  if (toasts.length === 0) return null;
  return (
    <Layer>
      <div className="toastContainer" role="status" aria-live="polite">
        {toasts.map((t) => {
          const Icon = t.icon ?? ICON[t.kind];
          return (
            <div key={t.key} className="toast">
              <Icon size="xs" color={ICON_COLOR[t.kind]} />
              <Text variant="body-sm/medium" color="text-strong" className="toastMessage">
                {t.message}
              </Text>
            </div>
          );
        })}
      </div>
    </Layer>
  );
}
