import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { getRoute, useRoute } from "@/router";
import { isBlockedOrIgnored } from "@/stores/relationship";
import { fetchSummary, useSummaries, useTopicsVisible, type ConversationSummary } from "@/stores/summaries";
import { visibleTopic } from "./position";

type Jump = (id: string, position?: "summary") => void;

export function useTopics(channelId: string, relationships: number, jump: Jump) {
  const route = useRoute();
  const visible = useTopicsVisible();
  const here = route.name === "channel" && route.channelId === channelId;
  const state = useSummaries(channelId, visible && here);
  const { enabled, scope } = state;
  const rows = useMemo(() => state.rows.length ? state.rows.filter((row) => !row.people.some(isBlockedOrIgnored)) : state.rows, [state.rows, relationships]);
  const [selection, select] = useState<{ id: string; scope: object }>();
  const selected = selection?.scope === scope && enabled ? rows.find((row) => row.id === selection.id) : undefined;
  const pendingLink = useRef<string | undefined>(undefined);
  const linkScope = useMemo(() => scope, [route]);

  useEffect(() => {
    select(undefined);
    if (!enabled || !here || !route.summaryId || linkScope !== scope) return;
    const id = route.summaryId;
    pendingLink.current = id;
    let active = true;
    void fetchSummary(channelId, id).then((row) => {
      if (!active || !row || getRoute() !== route || pendingLink.current !== id || row.people.some(isBlockedOrIgnored)) return;
      select({ id, scope });
      if (!route.messageId) jump(row.startId, "summary");
    });
    return () => { active = false; };
  }, [channelId, enabled, route, jump, scope, linkScope, here]);

  function choose(row: ConversationSummary) {
    pendingLink.current = undefined;
    select({ id: row.id, scope });
    void fetchSummary(channelId, row.id);
    jump(row.startId, "summary");
  }
  return { ...state, rows, choose, selection, selected };
}

export type Topics = ReturnType<typeof useTopics>;

export function useTopicIndex(channelId: string, scroller: RefObject<HTMLDivElement | null>, { selection, selected, rows }: Topics) {
  const [visible, setVisible] = useState(0);
  const [released, release] = useState<typeof selection>();
  useLayoutEffect(() => {
    const view = scroller.current;
    if (!view || !rows.length) return;
    let timer: ReturnType<typeof setTimeout>;
    const measure = () => setVisible(visibleTopic(view, channelId, rows));
    const changed = () => {
      clearTimeout(timer);
      timer = setTimeout(measure, 300);
    };
    const manual = () => release(selection);
    const controller = new AbortController();
    const options = { signal: controller.signal, passive: true };
    view.addEventListener("scroll", changed, options);
    for (const event of ["wheel", "touchmove", "pointerdown", "keydown"]) view.addEventListener(event, manual, options);
    const observer = new ResizeObserver(changed);
    observer.observe(view);
    if (view.firstElementChild) observer.observe(view.firstElementChild);
    measure();
    return () => { clearTimeout(timer); controller.abort(); observer.disconnect(); };
  }, [channelId, scroller, rows, selection]);
  return selected && selection !== released ? rows.indexOf(selected) : visible;
}
