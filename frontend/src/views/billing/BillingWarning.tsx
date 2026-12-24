import { Anchor, Text } from "@/components/common";
import { WarningIcon } from "@/icons";
import "./billingWarning.css";

export function BillingWarning() {
  return <div role="note" className="billingWarning">
    <WarningIcon size="sm" color="var(--icon-feedback-warning)" aria-hidden />
    <Text variant="body-sm/medium" color="text-default">
      We recommend buying and managing Nitro in the official Discord client or on <Anchor href="https://discord.com/nitro">discord.com</Anchor>.
      Wailscord takes no responsibility for billing problems.
    </Text>
  </div>;
}
