import { useEffect, useRef, useState } from "react";
import { Anchor, Avatar, Heading, Spinner, Text, TextButton } from "@/components/common";
import { announce } from "@/components/common/announce";
import { LinkExternalSmallIcon } from "@/icons";
import { AppService, errorText, NativeEvents } from "@/platform/native";
import type { RemoteAuthEvent, RemoteAuthUser } from "@/platform/types";
import { QRCode } from "./QRCode";
import { showToast } from "@/extensions/registry";
import { t, tx } from "@/i18n";
import type { LoginPrompt } from ".";

type View = { kind: "loading" } | { kind: "error"; message: string } | { kind: "qr"; url: string } | { kind: "scanned"; user: RemoteAuthUser };

function avatarURL(user: RemoteAuthUser): string {
  if (user.avatar != null) return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.webp?size=240`;
  const index = user.discriminator === "0" || user.discriminator === "" ? Number((BigInt(user.id) >> 22n) % 6n) : Number(user.discriminator) % 5;
  return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
}

function Pending({ view }: { view: Extract<View, { kind: "loading" | "qr" }> }) {
  const ready = view.kind === "qr";
  useEffect(() => { if (ready) announce(t("j2p125")); }, [ready]);
  return (
    <>
      <div className="qrCodeContainer" role={ready ? "img" : undefined} aria-label={ready ? t("SzYj9v") : undefined} tabIndex={ready ? 0 : undefined}>
        {ready ? (
          <QRCode url={view.url} size={160} />
        ) : (
          <div className="qrCodeOverlay" aria-label={t("BUGkVF")} aria-busy>
            <Spinner type="wanderingCubes" aria-hidden />
          </div>
        )}
      </div>
      <Heading variant="heading-xl/semibold" color="text-strong" className="authTitle">
        {t("UPiHaL")}
      </Heading>
      <Text variant="body-md/normal" color="text-default">
        {tx("Qq+A6i")}
      </Text>
      <div className="qrPasskey">
        <Anchor href="https://discord.com/login" title="Passkeys sign you in to Discord in your browser only.">
          {t("/kpMDt")} <LinkExternalSmallIcon size="xs" />
        </Anchor>
      </div>
    </>
  );
}

function Scanned({ user, restart }: { user: RemoteAuthUser; restart: () => void }) {
  return (
    <>
      <Avatar src={avatarURL(user)} size={120} status="online" device="mobile" className="qrAvatar" aria-label={user.username} />
      <Heading variant="heading-xl/semibold" color="text-strong" className="authTitle">
        {t("apGCUT")}
      </Heading>
      <Text variant="body-md/normal" color="text-default">
        {t("Cbl5JK", { username: user.username })}
      </Text>
      <div className="startOverButton">
        <TextButton textVariant="body-sm/normal" onClick={restart}>{t("nOOhwo")}</TextButton>
      </div>
    </>
  );
}

function ActivePanel({ prompt, restart }: { prompt?: LoginPrompt; restart: () => void }) {
  const [view, setView] = useState<View>({ kind: "loading" });
  useEffect(() => {
    const id = prompt?.id ?? "";
    const panel = crypto.randomUUID();
    const lifetime = new AbortController();
    const signal = prompt ? AbortSignal.any([prompt.signal, lifetime.signal]) : lifetime.signal;
    const off = NativeEvents.onRemoteAuth((e: RemoteAuthEvent) => {
      if (signal.aborted || (e.prompt ?? "") !== id || e.panel !== panel) return;
      if (e.stage === "qr" && e.url != null) setView({ kind: "qr", url: e.url });
      else if (e.stage === "scanned" && e.user != null) setView({ kind: "scanned", user: e.user });
      else if (e.stage === "error") setView({ kind: "error", message: t("xSCvBf") });
      else setView({ kind: "loading" });
    });
    const cancel = () => {
      void AppService.cancelRemoteAuth(id, panel).catch((err) => {
        if (!prompt?.signal.aborted) showToast(errorText(err), { kind: "error" });
      });
    };
    queueMicrotask(async () => {
      if (signal.aborted) return;
      try {
        await AppService.startRemoteAuth(id, panel);
      } catch (err) {
        if (!signal.aborted) setView({ kind: "error", message: errorText(err) });
        return;
      }
      if (signal.aborted) cancel();
      else signal.addEventListener("abort", cancel, { once: true });
    });
    return () => {
      lifetime.abort();
      off();
    };
  }, [prompt]);
  if (view.kind === "scanned") return <Scanned user={view.user} restart={restart} />;
  if (view.kind === "error") return (
    <>
      <Text role="alert" variant="body-md/normal" color="text-feedback-critical">{view.message}</Text>
      <TextButton textVariant="body-sm/normal" onClick={restart}>{t("hxmQ/e")}</TextButton>
    </>
  );
  return <Pending view={view} />;
}

export function QRLogin({ prompt }: { prompt?: LoginPrompt }) {
  const container = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const node = container.current;
    if (!node) return;
    const update = () => setVisible(!document.hidden && node.clientWidth > 0);
    const observer = new ResizeObserver(update);
    observer.observe(node);
    document.addEventListener("visibilitychange", update);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  return (
    <div className="qrLogin" ref={container}>
      <div className="qrLoginInner">
        {visible && <ActivePanel key={revision} prompt={prompt} restart={() => setRevision((n) => n + 1)} />}
      </div>
    </div>
  );
}
