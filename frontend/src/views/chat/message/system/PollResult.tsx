import type { Message } from "@/discord/types";
import { Button } from "@/components/common";
import { CheckmarkSmallBoldIcon, EmojiFaceWithCrossedOutEyesIcon } from "@/icons";
import { t } from "@/i18n";
import { emojiImageURL } from "@/markdown";
import { channelPath, navigate } from "@/router";
import { emojiURL } from "@/utils";

export function PollResult({ message }: { message: Message }) {
  const fields = Object.fromEntries((message.embeds[0]?.fields ?? []).map((field) => [field.name, field.value]));
  const votes = Number(fields.total_votes ?? 0);
  const winner = fields.victor_answer_id != null;
  const percent = votes > 0 ? Math.round(Number(fields.victor_answer_votes ?? 0) / votes * 100) : 0;
  const emoji = fields.victor_answer_emoji_name;
  const reference = message.message_reference;
  const jump = () => { if (reference?.message_id != null) navigate(channelPath(reference.guild_id ?? message.guild_id ?? null, reference.channel_id ?? message.channel_id, reference.message_id)); };
  return <div className="pollResult container">
    {(votes === 0 || emoji != null) && <div className="imageContainer">{votes === 0 ? <EmojiFaceWithCrossedOutEyesIcon size="md" /> : <img src={fields.victor_answer_emoji_id == null ? emojiImageURL(emoji ?? "") : emojiURL(fields.victor_answer_emoji_id, fields.victor_answer_emoji_animated === "true", 32)} alt={emoji} />}</div>}
    <div className="description"><div className="victorAnswer">{votes === 0 ? t("a+lSZ/") : winner ? <><span className="victorAnswerText">{fields.victor_answer_text}</span><CheckmarkSmallBoldIcon size="xs" /></> : t("kPN9si")}</div>{votes > 0 && <div className="pollResultPercentage">{winner && <>{t("ufIDIx")} &bull; </>}{percent}%</div>}</div>
    {reference?.message_id != null && <Button variant="secondary" size="small" onClick={jump}>{t("Jw7Vbf")}</Button>}
  </div>;
}
