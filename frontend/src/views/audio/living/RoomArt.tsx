import { WindowImage } from "@/components/common/WindowImage";
import { proxied } from "@/platform/native";

export function RoomArt({ art, className }: { art: string; className?: string }) {
  return <WindowImage draggable={false} className={className} alt="" src={proxied(`https://cdn.discordapp.com/assets/content/${art}`)} />;
}
