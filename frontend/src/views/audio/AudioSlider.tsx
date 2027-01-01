import type { ReactNode } from "react";
import { Field, Slider, useFieldIds, type SliderProps } from "@/components/common";
import { SettingRow } from "../settings/ui";

interface AudioSliderProps extends Pick<SliderProps, "value" | "min" | "max" | "disabled" | "onChange" | "onChangeEnd"> {
  title: string;
  subtitle?: ReactNode;
  format?: (value: number) => string;
}

const percent = (value: number) => `${value.toFixed(0)}%`;

export function AudioSlider({ title, subtitle, format = percent, ...slider }: AudioSliderProps) {
  const ids = useFieldIds();
  return <SettingRow title={title}>
    <Field ids={ids} label={title} description={subtitle} disabled={slider.disabled}>
      <Slider {...slider} id={ids.controlId} formatValue={format} aria-labelledby={ids.labelId} aria-describedby={subtitle == null ? undefined : ids.descriptionId} />
    </Field>
  </SettingRow>;
}
