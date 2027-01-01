import { Button, Text } from "@/components/common";
import { t } from "@/i18n";
import { LinkIcon } from "@/icons";
import { sendMessage } from "@/stores/actions/messages";
import { planCardShare } from "@/views/chat/message/cardDelivery";
import { ShareCard } from "@/views/chat/message/ShareCard";
import { copyText } from "@/views/menus/shared";
import { MusicImage } from "./MusicImage";

export interface MusicShareTarget { kind: "song" | "artist"; shareUrl: string; title: string; subtitle?: string | null; imageUrl?: string }
export function ShareMusic({ target, onClose }: { target: MusicShareTarget; onClose: () => void }) {
  const { shareUrl, title, subtitle, imageUrl, kind } = target;
  return <ShareCard title={t("+SkRRj")} subtitle={t("VA+btJ")} close={onClose}
    actions={<Button variant="secondary" icon={LinkIcon} aria-label={t("WqhZss")} onClick={() => copyText(shareUrl, t("L/PwZf"))} />}
    preview={<div className="hubSharePreview">
      <div>
        <Text variant="body-md/medium" lineClamp={1}>{title}</Text>
        {subtitle && <Text variant="body-sm/medium" color="text-muted" lineClamp={1}>{subtitle}</Text>}
      </div>
      <MusicImage src={imageUrl} artist={kind === "artist"} />
    </div>}
    plan={(rows, comment, cancelled) => planCardShare(rows, comment, () => !cancelled(), (channel, text, nonce) =>
      sendMessage(channel.id, `${shareUrl}\n\n${text}`, { nonce, optimistic: false, location: "Server Hub", allowedMentions: { parse: [] } }))} />;
}
