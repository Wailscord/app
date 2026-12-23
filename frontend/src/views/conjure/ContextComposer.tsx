import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { Button, Modal, Text } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { t } from "@/i18n";
import { MagicWandIcon } from "@/icons";
import { useAccess } from "@/stores/channelAccess";
import { useLurkingStore } from "@/stores/lurking";
import { canCreateProject, canUseProjects } from "@/stores/projectAccess";
import { useUserStore } from "@/stores/user";
import { openModal } from "@/views/menus/shared";
import { hideInstantInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { HomeComposer, type PromptWriter } from "./HomeComposer";
import { Featured } from "./ProjectHome";
import { openProjectHome, useProjectAccess } from "./projects";

interface Source { guildId?: string; closeSurface: () => void | false; disabled?: boolean }

export function MakeYourOwn({ guildId, closeSurface, disabled }: Source) {
  const allowed = useProjectAccess(guildId);
  const account = useUserStore(s => s.currentUserId);
  const session = useUserStore(s => s.authSession);
  const generation = useLurkingStore(s => s.generation);
  if (!allowed || !account || !session) return null;
  function open() {
    if (!account || !canUseProjects(guildId) || session !== useUserStore.getState().authSession ||
      generation !== useLurkingStore.getState().generation || closeSurface() === false) return;
    openModal(close => <ContextComposer {...{ account, guildId, session, generation, close }} />);
  }
  return <Button variant="secondary" size={guildId ? "medium" : "small"} icon={MagicWandIcon} disabled={disabled}
    aria-haspopup="dialog" onClick={open}>{t("ewjRj6")}</Button>;
}

function ContextComposer({ guildId, account, session, generation, close }: {
  guildId?: string; account: string; session: object | null; generation: number; close: () => void;
}) {
  const scroll = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const prompt = useRef<PromptWriter>(null);
  const reduced = useReducedMotion();
  const access = useProjectAccess(guildId);
  const create = useAccess(() => canCreateProject(guildId));
  const viewer = useUserStore(s => s.currentUserId === account && s.authSession === session);
  const live = useLurkingStore(s => s.generation === generation);
  const hide = useStreamerMode(hideInstantInvites);
  const allowed = access && viewer && live;
  const [columns, setColumns] = useState(3);
  useLayoutEffect(() => {
    if (!allowed) { close(); return; }
    const node = content.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width;
      setColumns(width >= 692 ? 3 : width >= 456 ? 2 : 1);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [allowed, close]);
  if (!allowed) return null;
  const title = t(guildId ? "G0N35R" : "KSdl8e");
  function fill(text: string) {
    if (!canCreateProject(guildId) || useUserStore.getState().authSession !== session) return;
    prompt.current?.fill(text);
    scroll.current?.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
  }
  return <Modal aria-label={title.replace("\n", " ")} className="cjContext" size="dynamic" onClose={close} bodyRef={scroll}>
    <div ref={content} className="cjContextBody" style={{ "--cj-columns": columns } as CSSProperties}
      onDragOver={event => { if (event.dataTransfer.types.includes("Files")) event.preventDefault(); }}
      onDrop={event => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        event.stopPropagation();
        prompt.current?.drop();
      }}>
      <header className="cjHomeHeader cjHomeInset">
        <h1 className="nitro-md">{title}</h1>
        <Text variant="body-md/normal" color="text-strong">{t(guildId ? "JMKCxT" : "16yJd1")}</Text>
      </header>
      {create ? <HomeComposer key={String(hide)} ref={prompt} account={account} guildId={guildId} reduced={reduced}
        placeholder={t(guildId ? "8NeF2H" : "EHIeGB")} /> :
        <div className="cjHomeComposer">
          <Text>{t("+aodaP")}</Text>
          <Button onClick={() => {
            if (!canUseProjects(guildId) || !canCreateProject() || useUserStore.getState().authSession !== session) return;
            close();
            openProjectHome(undefined, true);
          }}>{t("q5uYqG")}</Button>
        </div>}
      <Featured target={guildId ? "server" : "profile"} columns={columns} fill={create ? fill : undefined} />
    </div>
  </Modal>;
}
