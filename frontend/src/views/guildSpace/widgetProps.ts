import type { ButtonHTMLAttributes, Ref } from "react";
import type { GuildSpaceHydration, GuildSpaceWidget, GuildSpaceWidgetConfig } from "@/discord/guildSpace";

export interface GuildSpaceWidgetProps {
  guildId: string;
  widget: GuildSpaceWidget;
  mode: "view" | "edit";
  hydration?: GuildSpaceHydration;
  lock?: { boostPrice: number | null; powerupSkuId: string | null };
  disabled?: boolean;
  dragHandleRef?: Ref<HTMLButtonElement>;
  dragHandleProps?: ButtonHTMLAttributes<HTMLButtonElement>;
  onRemove?: () => void;
  onCommitConfig?: (widgetId: string, config: GuildSpaceWidgetConfig) => void;
  launchWhiteboard: () => Promise<void>;
  openWidgetBoost: (skuId: string | null) => Promise<void>;
}
