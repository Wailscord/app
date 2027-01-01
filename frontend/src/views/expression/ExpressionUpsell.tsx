import { useEffect, useRef, useState } from "react";
import { Button, Heading, Text, useFocusLock } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { XSmallIcon } from "@/icons";
import { t } from "@/i18n";
import { proxied } from "@/platform/native";
import { navigate } from "@/router";
import { NitroButton } from "@/views/nitroSubscription/NitroOffer";
import "./expressionUpsell.css";

const CDN = "https://cdn.discordapp.com/assets/content/";
const emojiVideo = `${CDN}75e94ffcd07b3b84cdd4305c93b43b3c94bf3ae56ace551f59b8dba7f3616c1c.webm`;
const soundVideo = `${CDN}c6188b952b5f1901da6986f4f06d690db24c805dfed5df35db3537ed5efb35a5.webm`;
const stickerArt = `${CDN}c561ce5c9866c0bdb3f8c9dc43164f873414c3d905d1ab4beace8020dc4933fc.svg`;
const loopAt = 5;

function LoopingVideo({ src }: { src: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const reduce = useReducedMotion();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (reduce) video.current?.pause();
  }, [reduce]);
  if (failed) return null;
  return <video ref={video} src={proxied(src)} autoPlay={!reduce} muted playsInline preload="metadata" aria-hidden onError={() => setFailed(true)}
    onEnded={({ currentTarget }) => {
      currentTarget.currentTime = loopAt;
      void currentTarget.play();
    }} />;
}

interface Props {
  title: string;
  text: string;
  graphic: "emoji" | "sticker" | "sound";
  close(): void;
  buy(): void;
}

function Graphic({ graphic }: Pick<Props, "graphic">) {
  if (graphic === "sticker") return <img src={proxied(stickerArt)} alt="" width={288} height={162} />;
  return <LoopingVideo src={graphic === "emoji" ? emojiVideo : soundVideo} />;
}

export function ExpressionUpsell({ title, text, graphic, close, buy }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusLock(ref);
  return <>
    <div className="expressionUpsellScrim" role="none" onClick={close} />
    <div ref={ref} className="expressionUpsell" data-color={graphic === "sound" ? "green" : "nitro-pink"} role="dialog" tabIndex={-1} aria-label={title}>
      <Button className="expressionUpsellClose" variant="icon-only" size="small" icon={XSmallIcon} aria-label={t("cpT0Cq")} onClick={close} />
      <div className="expressionUpsellContent">
        <div className="expressionUpsellGraphic"><Graphic graphic={graphic} /></div>
        <Heading variant="heading-xl/semibold" color="text-strong" className="expressionUpsellTitle">{title}</Heading>
        <Text variant="body-md/medium" color="text-subtle" className="expressionUpsellText">{text}</Text>
      </div>
      <div className="expressionUpsellFooter">
        <Button variant="secondary" fullWidth onClick={() => {
          close();
          navigate("/store");
        }}>{t("ZnqyZ2")}</Button>
        <NitroButton fullWidth onClick={buy}>{t("BmJkbd")}</NitroButton>
      </div>
    </div>
  </>;
}
