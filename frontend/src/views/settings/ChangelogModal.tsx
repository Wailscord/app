import { useEffect, useState } from "react";
import { Button, Modal, Spinner, Text } from "@/components/common";
import { FacebookNeutralIcon, InstagramNeutralIcon, XNeutralIcon } from "@/icons";
import { t, useLocale } from "@/i18n";
import { contentLink } from "@/markdown/links";
import { proxied } from "@/platform/native";
import { useChangelog, type ChangelogRequest } from "@/stores/changelog";
import { VideoEmbedPlayer } from "@/views/chat/accessories/VideoEmbedPlayer";
import { closeChangelog, loadChangelog, type Changelog, type ChangelogResult } from "./changelog";
import { ChangelogCopy } from "./ChangelogCopy";
import { useSettingsRuntime } from "./runtime";
import "./changelog.css";

export function ChangelogContent({ entry, close }: { entry: Changelog; close(): void }) {
  return <div className="changelogContent" tabIndex={0} role="region" aria-label={t("HzBchE")}>
    {entry.videoId ? <div className="changelogVideo"><VideoEmbedPlayer key={entry.videoId} provider="youtube" surface="changelog" videoId={entry.videoId} label={t("LRmNAl")} /></div> :
      entry.image && <img className="changelogImage" src={proxied(entry.image)} alt="" width={432} height={240} />}
    <ChangelogCopy body={entry.body} close={close} />
  </div>;
}

function Footer() {
  const locale = useLocale();
  return <div className="changelogFooter">
    <a {...contentLink(locale === "ja" ? "https://twitter.com/discord_jp" : "https://twitter.com/discord")} aria-label={t("/84uiD")}><XNeutralIcon size="xs" /></a>
    <a {...contentLink("https://www.facebook.com/discord/")} aria-label={t("h0or/l")}><FacebookNeutralIcon size="xs" /></a>
    <a {...contentLink("https://www.instagram.com/discord/")} aria-label={t("5uVPyf")}><InstagramNeutralIcon size="xs" /></a>
    <Text variant="body-xs/normal">{t("EjVVI7")}</Text>
  </div>;
}

function ChangelogModal({ request, build, locale }: { request: ChangelogRequest; build: number; locale: string }) {
  const [result, setResult] = useState<ChangelogResult>();
  useEffect(() => {
    const controller = new AbortController();
    void loadChangelog(request, build, locale, controller.signal).then((value) => {
      if (controller.signal.aborted) return;
      if (value === null || (!request.manual && document.querySelector('[role="dialog"]'))) closeChangelog(request);
      else setResult(value);
    });
    return () => controller.abort();
  }, [request, build, locale]);
  const close = () => closeChangelog(request, typeof result === "object" ? result : undefined);
  if (!result && !request.manual) return null;
  if (typeof result === "string") return <Modal title={t(result === "outdated" ? "V9ospk" : "O1iRT8")} onClose={close}
    footer={<Button onClick={close}>{t("BddRzS")}</Button>} />;
  return <Modal title={t("LRmNAl")} className="changelogModal" onClose={close} footer={result && <Footer />}
    subtitle={result && t("Fb8xx2", { date: new Date(`${result.date}T00:00:00`) })}>
    {result ? <ChangelogContent entry={result} close={close} /> : <Spinner type="spinningCircle" />}
  </Modal>;
}

export function ChangelogHost() {
  const request = useChangelog((state) => state.request);
  const v = useChangelog((state) => state.v);
  const build = useSettingsRuntime((state) => state.boot?.build.clientBuildNumber);
  const locale = useLocale();
  return request && build != null ? <ChangelogModal key={`${v}:${request.manual}:${request.date ?? ""}:${build}:${locale}`}
    request={request} build={build} locale={locale} /> : null;
}
