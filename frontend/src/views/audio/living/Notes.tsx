import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Avatar, Popout } from "@/components/common";
import { t } from "@/i18n";
import { TrashIcon } from "@/icons";
import { Markdown, parseTopic } from "@/markdown";
import { useMember } from "@/stores/member";
import { isBlockedOrIgnored, useRelationshipStore } from "@/stores/relationship";
import { getUser, useUser } from "@/stores/user";
import { displayAvatarURL, displayName } from "@/utils";
import { prepareContent } from "@/views/composer/content";
import { EditInput } from "@/views/composer/EditInput";
import { noteLength, noteLimit, validNote, type RoomNote } from "./objects";
import { Pin, pinStyle, useNoteTargets } from "./Placement";
import { canInteract, changeObject, createNote, type Room } from "./room";
import type { RoomProps } from "./RoomScreen";
import type { Position } from "./scene";

interface EditorProps extends Pick<RoomProps, "channel" | "room"> {
  position: Position;
  close(): void;
}

export function NoteEditor({ channel, room, position, close }: EditorProps) {
  const [text, setText] = useState("");
  const sent = useRef(false);
  function submit() {
    if (sent.current || !room.data || !canInteract(room) || !validNote(text) || room.data.notes.size + room.creating.size >= noteLimit) return;
    const content = prepareContent(text, room.guild);
    if (!validNote(content)) return;
    sent.current = true;
    void createNote(room, content, position);
    close();
  }
  return <Popout shouldShow position="top" spacing={16} onRequestClose={close} renderPopout={() =>
    <div className="livingWriter" role="dialog" aria-label={t("IAcEEn")}>
      <EditInput channel={channel} mode="roomNote" value={text} max={noteLength} onChange={setText} submit={submit} cancel={close} disabled={false} />
    </div>}>
    <div className="livingGhost" style={pinStyle(position)}><Pin /></div>
  </Popout>;
}

function NoteContent({ room, note }: { room: Room; note: RoomNote }) {
  const nodes = useMemo(() => parseTopic(note.content), [note.content]);
  return <div className="livingNoteText body-sm/normal scroller-thin"><Markdown nodes={nodes} channelId={room.id} guildId={room.guild} /></div>;
}

function Note({ room, note }: { room: Room; note: RoomNote }) {
  const user = useUser(note.created_by);
  const member = useMember(room.guild, note.created_by);
  const place = useNoteTargets();
  if (!user || isBlockedOrIgnored(note.created_by)) return null;
  const userName = displayName(user, member);
  const label = t("w5Latp", { userName });
  const button = <button type="button" className="livingNote wc-focus-ring" aria-label={label}
    style={pinStyle(note.position)} {...place?.(note.position, label)}><Pin /></button>;
  return <div role="listitem">{place ? button : <Popout position="top" renderPopout={() =>
    <div className="livingPaper" role="dialog" aria-label={label}>
      <div className="livingAuthor body-md/normal">
        <Avatar src={displayAvatarURL(user, member, room.guild, false, 32)} size={24} aria-label={userName} />
        <span>{userName}</span>
        <button type="button" className="wc-focus-ring" aria-label={t("oyYWHE")} title={t(room.joined ? "oyYWHE" : "qRXats")}
          disabled={!room.joined || room.changing.has(note.object_id)} onClick={event => {
            if (event.isTrusted) void changeObject(room, "delete", note.object_id);
          }}><TrashIcon size="sm" /></button>
      </div>
      <NoteContent room={room} note={note} />
    </div>}>{button}</Popout>}</div>;
}

export function Notes({ room }: { room: Room }) {
  const notes = room.data?.notes;
  const previous = useRef<typeof notes>(undefined);
  const [notice, announce] = useState("");
  useRelationshipStore(s => s.v);
  useLayoutEffect(() => {
    const last = previous.current;
    previous.current = notes;
    if (!notes || !last) return;
    const text: string[] = [];
    const changed = (note: RoomNote, added: boolean) => {
      if (isBlockedOrIgnored(note.created_by)) return;
      const userName = displayName(getUser(note.created_by));
      if (userName) text.push(t(added ? "zTbxKr" : "DO8iXB", { userName }));
    };
    for (const [id, note] of notes) if (!last.has(id)) changed(note, true);
    for (const [id, note] of last) if (!notes.has(id)) changed(note, false);
    if (text.length) announce(text.join(". "));
  }, [notes]);
  return <>
    <div role="status" className="hiddenVisually">{notice}</div>
    {Array.from(room.creating, (position, index) => <div key={index} className="livingGhost" style={pinStyle(position)}><Pin /></div>)}
    {!!notes?.size && <div role="list" aria-label={t("zzZaRe")}>
      {Array.from(notes.values(), note => <Note key={note.object_id} room={room} note={note} />)}
    </div>}
  </>;
}
