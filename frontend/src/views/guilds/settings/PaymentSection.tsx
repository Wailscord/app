import { useId, type ReactNode } from "react";
import { Text } from "@/components/common";

export function PaymentSection({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return <section className="creatorPaymentSection" aria-labelledby={id}><Text tag="h3" id={id} variant="body-lg/medium" color="text-strong">{title}</Text>{children}</section>;
}
