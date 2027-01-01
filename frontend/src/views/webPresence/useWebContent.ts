import { useEffect, useRef, useState } from "react";
import { loadWebContent, saveWebContent, webDraft, webPatch, type WebContent, type WebDraft, type WebFeature, type WebFeatureDraft } from "@/stores/actions/webPresence";
import { useWebPresence } from "@/stores/webPresence";

export type WebContentEditor = ReturnType<typeof useWebContent>;

export function useWebContent(guildId: string) {
  const enabled = useWebPresence(guildId);
  const [content, setContent] = useState<WebContent>();
  const [draft, setDraft] = useState<WebDraft>();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState<{ open?: WebFeature; returnTo?: WebFeature }>({});
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const accept = (value: WebContent) => {
    setContent(value);
    setDraft(webDraft(value));
  };
  useEffect(() => {
    if (!enabled) return;
    let current = true;
    loadWebContent(guildId).then((value) => { if (current) accept(value); }, () => undefined);
    return () => { current = false; };
  }, [guildId, enabled]);
  const patch = content && draft && webPatch(content, draft);
  async function save() {
    if (!patch || saving) return;
    setSaving(true);
    setFailed(false);
    try {
      const saved = await saveWebContent(guildId, patch);
      if (mounted.current) accept(saved);
    } catch {
      if (mounted.current) setFailed(true);
    } finally {
      if (mounted.current) setSaving(false);
    }
  }
  return {
    enabled, content, draft, saving, failed, dirty: !!patch, save, returnTo: view.returnTo,
    open: enabled && content ? view.open : undefined,
    show(feature?: WebFeature) { setView((current) => ({ open: feature, returnTo: feature ? undefined : current.open })); },
    change(feature: WebFeature, value: Partial<WebFeatureDraft>) {
      setFailed(false);
      setDraft((current) => current && { ...current, [feature]: { ...current[feature], ...value } });
    },
    reset() {
      setFailed(false);
      setView({});
      if (content) setDraft(webDraft(content));
    },
  };
}
