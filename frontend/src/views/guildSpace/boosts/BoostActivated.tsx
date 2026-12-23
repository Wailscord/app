import { useRef, useState, type ReactNode } from "react";
import { Button, Layer } from "@/components/common";
import { IllustratedModal } from "@/components/common/IllustratedModal";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import type { Guild } from "@/discord/types";
import { t, tx } from "@/i18n";
import { proxied } from "@/platform/native";

const content = "https://cdn.discordapp.com/assets/content/";
const media = (name: string) => proxied(content + name) ?? content + name;
const videos = {
  entry: "4a769c43b3a02520a00fcb782469e485baafbd948bc051e0a2c287df639bfac8.mp4",
  idle: "a474630c022b1935c7aa023ab813ed6771e795cd09e104169eb5493cd97b480b.mp4",
  gemEntry: "92c8e0db0f501640be4561aad071382961b2d27697426fedd2a9c2ee066fca9c.mp4",
  gemIdle: "4f4338e03e1b4ca4252f31224716f4f9f5bfdefc8c057c8a5e7cfabe6309c72d.mp4",
};
const stillGem = "0f6e600fdc4948050869dfd104a8101154fe07ef3bddf5fb0e21ab070be221a2.png";
const stillCelebration = "5211bb6d712707a9ccfb69d14b3ead6a5ca172e1d1098e357b1d4865e90b525b.png";

function message(guild: Guild | undefined, count: number, transfer: boolean): ReactNode {
  const values = { guildName: guild?.name, guildSubscriptionQuantity: count };
  if (transfer) return tx(guild ? "Ps/5bb" : "mYRfYx", values);
  return tx(guild ? "IeFTQu" : "4fw/T2", values);
}

export function BoostActivated({ guild, count, transfer = false, onClose }: { guild?: Guild; count: number; transfer?: boolean; onClose(): void }) {
  const reduced = useReducedMotion();
  const [failed, setFailed] = useState(false);
  const [idle, setIdle] = useState(false);
  const loop = useRef<HTMLVideoElement>(null);
  const animated = !reduced && !failed;
  const video = { muted: true, playsInline: true, "aria-hidden": true, onError: () => setFailed(true) };
  return <>
    {!reduced && <Layer><div className="boostCelebration" aria-hidden>{animated ? <>
      <video {...video} autoPlay hidden={idle} src={media(videos.entry)} onEnded={() => { setIdle(true); void loop.current?.play().catch(() => setFailed(true)); }} />
      <video {...video} ref={loop} loop hidden={!idle} preload="auto" src={media(videos.idle)} />
    </> : <img src={media(stillCelebration)} alt="" />}</div></Layer>}
    <IllustratedModal title={t(transfer ? "5uYZHN" : "mpb7t3")} subtitle={message(guild, count, transfer)} onClose={onClose} className="boostActivated"
      graphic={animated ? <video {...video} key={String(idle)} autoPlay loop={idle} poster={media(stillGem)} src={media(idle ? videos.gemIdle : videos.gemEntry)} /> : media(stillGem)}
      footer={<Button onClick={onClose}>{t("/iTxgz")}</Button>} />
  </>;
}
