import { useEffect, useRef, useState, type ReactNode } from "react";
import { Spinner, Text } from "@/components/common";
import { ApplicationFlag, applicationFlags } from "@/discord/applicationFlags";
import { t } from "@/i18n";
import { AppsIcon } from "@/icons";
import { openApps } from "@/router";
import type { DirectoryApplication } from "@/stores/appDirectory";
import { applicationIconURL, assetURL } from "@/utils/cdn";
import { AppBanner } from "./AppBanner";

export function Loading({ busy, children }: { busy: boolean; children: ReactNode }) {
  return <div className="apps-loading" aria-busy={busy}>
    {busy && <div className="apps-progress"><Spinner type="spinningCircle" aria-label={t("pfChQr")} /></div>}
    <div inert={busy}>{children}</div>
  </div>;
}

export function DirectoryError() {
  return <div className="apps-error" role="alert">
    <img alt={t("/UJaI2")} src={assetURL("3aa7e375b23dc56f.svg")} />
    <Text variant="heading-xl/semibold" color="text-strong">{t("NGw8v2")}</Text>
    <Text variant="body-md/normal" color="text-default">{t("1XZRY4")}</Text>
  </div>;
}

export function AppIcon({ app, size }: { app: Pick<DirectoryApplication, "id" | "name" | "icon">; size: number }) {
  if (app.id === "-1") return <img className="apps-icon" src={assetURL("895f83ca258d6dcd.svg")} width={size} height={size} alt="" />;
  return app.icon ? <img className="apps-icon" src={applicationIconURL(app.id, app.icon, size)} width={size} height={size} alt="" />
    : <AppsIcon className="apps-icon" size="custom" width={size} height={size} />;
}

function AppCard({ app, showCategory }: { app: DirectoryApplication; showCategory?: boolean }) {
  const [focused, setFocused] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setVisible(true);
      observer.disconnect();
    });
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  const promoted = (applicationFlags(app) & ApplicationFlag.Promoted) !== 0n;
  const category = showCategory && app.categories?.[0]?.name;
  return <button className="apps-card" ref={ref} aria-label={`${t("np1Wru")}: ${app.name}`}
    onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
    onClick={() => openApps({ type: "application", applicationId: app.id, section: "about" })}>
    <span className="apps-cover">{visible && <AppBanner app={app} focused={focused} />}</span>
    <span className="apps-avatar">{visible && <AppIcon app={app} size={48} />}</span>
    <span className="apps-info">
      <Text variant="heading-sm/semibold" color="text-strong" lineClamp={1}>{app.name}</Text>
      {(category || promoted) && <span className="apps-meta">
        {category && <Text tag="span" variant="body-xs/medium" color="text-default" lineClamp={1}>{category}</Text>}
        {category && promoted && <Text tag="span" variant="body-xs/medium" color="text-subtle">&bull;</Text>}
        {promoted && <Text tag="span" variant="body-xs/medium" color="text-subtle">{t("/eVltv")}</Text>}
      </span>}
      <Text className="apps-description" variant="body-sm/medium" color="text-default" lineClamp={category || promoted ? 2 : 3}>
        {app.directory_entry?.short_description ?? app.description}
      </Text>
    </span>
  </button>;
}

export function AppGrid({ applications, showCategory }: { applications: DirectoryApplication[]; showCategory?: boolean }) {
  return <div className="apps-grid">{applications.map((app) => <AppCard key={app.id} app={app} showCategory={showCategory} />)}</div>;
}
