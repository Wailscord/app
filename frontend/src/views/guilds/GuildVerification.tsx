import { useEffect, useState } from "react";
import { Button, Heading, Text } from "@/components/common";
import { t, tx } from "@/i18n";
import { guildVerification, type VerificationBlock } from "@/stores/guildVerification";
import { useCurrentUser } from "@/stores/user";
import { assetURL } from "@/utils/cdn";
import { mediaTime } from "@/views/chat/accessories/media";
import { ResendVerification, VerificationDialog } from "@/views/settings/ResendVerification";
import "./memberScreening.css";
import "./guildVerification.css";

function reason(block: VerificationBlock, voice: boolean) {
  switch (block.kind) {
    case "role": return tx(voice ? "MZbCuG" : "HbivnU", { roleName: `@${block.role?.name ?? t("dRcLA2")}` });
    case "claim": return t(voice ? "IRxUlG" : "Eg3/c9");
    case "phone": return t(voice ? "vW8iUF" : "2dThMM");
    case "email": return t(voice ? "vdSOpz" : "FkGPS5");
    case "member": return t(voice ? "v1ktYb" : "IH7RMF", { min: block.minutes });
    case "account": return t(voice ? "sncw41" : "2JA2GH", { min: block.minutes });
  }
}

function Countdown({ deadline }: { deadline: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return <Text role="timer" tabularNumbers variant="body-md/semibold">{mediaTime(Math.max(0, Math.ceil((deadline - now) / 1000)))}</Text>;
}

interface Props {
  guildId: string;
  block: VerificationBlock;
  close?: () => void;
}

function Action({ guildId, block, close }: Props) {
  const [open, setOpen] = useState(false);
  const me = useCurrentUser();
  switch (block.kind) {
    case "role": {
      const { role } = block;
      if (role?.tags?.guild_connections !== null) return null;
      return <Button onClick={async () => {
        const { openLinkedRoles } = await import("./LinkedRoles");
        if (guildVerification(guildId, close ? "voice" : "text") !== block) return;
        close?.();
        openLinkedRoles(guildId, role.id);
      }}>{t("6Ge2LG")}</Button>;
    }
    case "email": return me?.email && <ResendVerification key={me.email} userId={me.id} email={me.email} />;
    case "claim": case "phone": return <>
      <Button onClick={() => setOpen(true)}>{t(block.kind === "claim" ? "fiNVin" : "50gfOv")}</Button>
      {open && <VerificationDialog action={block.kind} onClose={() => setOpen(false)} />}
    </>;
    case "member": case "account": return close ? <Button onClick={close}>{t("BddRzS")}</Button> :
      <Countdown key={block.deadline} deadline={block.deadline} />;
  }
}

export function GuildVerification({ guildId, block, close }: Props) {
  const action = <Action key={block.kind} guildId={guildId} block={block} close={close} />;
  if (!close) return <div className="memberScreening-bar guildVerification" role="status">
    <Text className="memberScreening-message" variant="body-md/semibold">{reason(block, false)}</Text>
    {action}
  </div>;
  return <div className="guildVerificationVoice" role="dialog" aria-label={t("6zY8BI")}>
    <img alt="" width={64} height={64} src={assetURL("dc0be2895b8884fd.svg")} />
    <div>
      <Heading variant="heading-sm/semibold">{t("6zY8BI")}</Heading>
      <Text variant="body-sm/normal">{reason(block, true)}</Text>
      <div className="guildVerificationActions">
        {action}
        {(block.kind === "claim" || block.kind === "email" || block.kind === "phone") &&
          <Button variant="link" onClick={close}>{t("oEAioF")}</Button>}
      </div>
    </div>
  </div>;
}
