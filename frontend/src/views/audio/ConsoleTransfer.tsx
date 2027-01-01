import type { AnimationItem } from "lottie-web/build/player/lottie_light";
import { useEffect, useRef, type ReactNode } from "react";
import { Heading, Text, TextButton } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { t, tx } from "@/i18n";
import { cancelTransfer, useConsole } from "@/stores/gameConsole";
import "./consoleTransfer.css";

function TransferArt() {
  const container = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  useEffect(() => {
    let animation: AnimationItem | undefined;
    let cancelled = false;
    async function play() {
      const [{ default: animationData }, { default: player }] = await Promise.all([
        import("./consoleTransfer.json"), import("lottie-web/build/player/lottie_light"),
      ]);
      if (cancelled || !container.current) return;
      animation = player.loadAnimation({ container: container.current, animationData, renderer: "svg", loop: true, autoplay: !reduced });
    }
    play().catch((error: unknown) => console.error("[console] transfer animation failed", error));
    return () => {
      cancelled = true;
      animation?.destroy();
    };
  }, [reduced]);
  return <div ref={container} className="consoleTransferArt" aria-hidden />;
}

export function ConsoleTransfer({ channelId, children }: { channelId: string; children: ReactNode }) {
  const type = useConsole((s) => s.awaiting?.channelId === channelId ? s.awaiting.type : undefined);
  if (!type) return children;
  return <div className="consoleTransfer" role="status">
    {type === "playstation" && <TransferArt />}
    <Heading variant="heading-sm/semibold" color="text-strong">{type === "xbox" ? "Transferring to Xbox" : t("C+tj1c")}</Heading>
    <Text variant="body-md/normal" color="text-default">{tx("nNHd/y", {
      $link: (label, key) => <TextButton key={key} className="consoleTransferCancel" textVariant="body-md/normal" onClick={() => void cancelTransfer()}>{label}</TextButton>,
    })}</Text>
  </div>;
}
