import { useState } from "react";
import { Button, Clickable, Modal, Text } from "@/components/common";
import { t } from "@/i18n";
import { PlayIcon } from "@/icons";
import { proxied } from "@/platform/native";
import "./serverBoosts.css";

const film = "https://cdn.discordapp.com/assets/content/f0b9a61f96ee69dc341c22c04fe6458660d9317caae3d381c05cf8348fca5b95.mp4";
const poster = "https://cdn.discordapp.com/assets/content/7b8d6c9c9f8bc8092089a2f55081695d40f7f303f053fcc6f944bf4b38403573.png";

export function BoostFilm({ pick }: { pick(): void }) {
  const [playing, setPlaying] = useState(false);
  return <>
    <Clickable className="serverBoostFilm wc-focus-ring" aria-label={t("103aY+")} onClick={() => setPlaying(true)}>
      <img src={proxied(poster)} alt="" />
      <Text variant="body-sm/semibold" color="text-overlay-light">{t("diMhWc")}</Text>
      <span><PlayIcon size="xs" color="currentColor" aria-hidden /></span>
    </Clickable>
    {playing && <Modal title={t("0f1VCH")} size="xxl" onClose={() => setPlaying(false)}
      footer={<Button onClick={() => { setPlaying(false); pick(); }}>{t("BMx1iy")}</Button>}>
      <video className="serverBoostVideo" src={proxied(film)} poster={proxied(poster)} controls autoPlay playsInline />
    </Modal>}
  </>;
}
