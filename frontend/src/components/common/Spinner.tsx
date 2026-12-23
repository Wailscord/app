import { t } from "@/i18n";
import { cx } from "./cx";
import "./spinner.css";

export type SpinnerType = "wanderingCubes" | "chasingDots" | "pulsingEllipsis" | "spinningCircle" | "lowMotion";

export interface SpinnerProps {
  type?: SpinnerType;
  className?: string;
  itemClassName?: string;
  animated?: boolean;
  "aria-label"?: string;
  "aria-hidden"?: boolean;
}

export function Spinner({ type = "wanderingCubes", className, itemClassName, animated = true, ...aria }: SpinnerProps) {
  const label = aria["aria-label"] ?? t("ZTNur7");
  if (type === "spinningCircle") {
    return (
      <div className={cx("spinner", !animated && "stopAnimation", className)} role="img" aria-label={label} aria-hidden={aria["aria-hidden"]}>
        <div className="inner spinningCircle">
          <svg className="circular" viewBox="25 25 50 50">
            <circle className="path path3" cx="50" cy="50" r="20" />
            <circle className="path path2" cx="50" cy="50" r="20" />
            <circle className="path" cx="50" cy="50" r="20" />
          </svg>
        </div>
      </div>
    );
  }
  const count = type === "pulsingEllipsis" || type === "lowMotion" ? 3 : 2;
  return (
    <span className={cx("spinner", !animated && "stopAnimation", className)} role="img" aria-label={label} aria-hidden={aria["aria-hidden"]}>
      <span className={cx("inner", type)}>
        {Array.from({ length: count }, (_, i) => (
          <span key={i} className={cx("item", itemClassName)} />
        ))}
      </span>
    </span>
  );
}
