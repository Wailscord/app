import type { Message } from "@/discord/types";
import { isDiscordNotice } from "@/stores/channel";

export function ageVerificationNotification(message: Message | undefined) {
  const embed = message?.embeds?.[0];
  if (!message || embed?.type !== "age_verification_system_notification" || !Array.isArray(embed.fields) || !isDiscordNotice(message)) return;
  const ctas = embed.fields.find((field) => field?.name === "ctas")?.value;
  const contentType = embed.fields.find((field) => field?.name === "content_type")?.value;
  return { ctas: typeof ctas === "string" ? ctas.split(",") : undefined, contentType };
}
