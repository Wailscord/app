import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { playSound } from "@/stores/notifications";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { playDefaultSound, useCanSendSounds } from "../callSounds";
import { useLiveVoice, type LiveCall } from "../liveVoice";
import { getDefaultSound, loadCatalog } from "../soundLibrary";
import { Notes, NoteEditor } from "./Notes";
import { growth, noteLimit } from "./objects";
import { pinStyle, Placement, useNoteTargets, type Draft } from "./Placement";
import { canInteract, changeObject, type Room } from "./room";
import { RoomArt } from "./RoomArt";
import type { RoomProps } from "./RoomScreen";
import { scenes } from "./scene";
import "./objects.css";

const stages = [
  { alt: "IrukuA", art: "7d268ba0beba3cfb5bfeb3c10c16d1056c46780f773201ed4d2d57a5bbc42180.png" },
  { alt: "yITFQ7", art: "de7498f5db50ccc9574b3a0f8f9798e982d91fa1a002cfde549ca6f030f7f6ee.png" },
  { alt: "uUhyVw", art: "c1e3c0cfe2ff776e1fac9d7e971ba70109bc2a2edfc802515bf20f59e8e7ed98.png" },
] as const;

function Plant({ room, data, busy }: { room: Room; data: NonNullable<Room["data"]>; busy: boolean }) {
  const plant = data.plant;
  const watered = plant?.watered;
  const [stage, setStage] = useState(() => growth(watered, Date.now()).stage);
  const [wiggle, animate] = useState(false);
  const place = useNoteTargets();
  useEffect(() => {
    let timer: number;
    function update() {
      const { stage, next } = growth(watered, Date.now());
      setStage(stage);
      if (next != null) timer = window.setTimeout(update, Math.min(next, 1_800_000));
    }
    update();
    return () => window.clearTimeout(timer);
  }, [watered]);
  const { x, y } = scenes[data.background].plant;
  const label = t(stages[stage].alt);
  const enabled = !!plant && room.joined && !busy && !room.changing.has(plant.id);
  const style = { left: `${x}%`, bottom: `${y}%` };
  const art = <>
    <RoomArt art="b15323ec3a6ec8843ec5c27fd46aa76b4c9f902b2033543e68d7aa8b9aff5520.png" />
    {stages.map(({ alt, art }, index) => (room.bucket !== 2 || index === 0) &&
      <RoomArt key={alt} art={art} className={index === stage ? "livingLeaves visible" : "livingLeaves"} />)}
  </>;
  if (room.bucket === 2) return <div className="livingPlant" role="img" style={style} aria-label={label}>{art}</div>;
  return <button className="livingPlant wc-focus-ring" type="button" aria-label={label} style={style} data-wiggle={wiggle}
    disabled={!enabled && !place} onAnimationEnd={() => animate(false)} onClick={event => {
      if (!event.isTrusted || !plant || !enabled || !canInteract(room)) return;
      animate(true);
      playSound("hang_status_select", 0.1);
      void changeObject(room, "water", plant.id);
    }} {...place?.({ x, y: 100 - y }, label)}>{art}</button>;
}

function quackAvailable() {
  const sound = getDefaultSound("1");
  return !!sound && sound.available !== false;
}

function Duck({ call, room, duck }: { room: Room; call: LiveCall; duck: typeof scenes[number]["duck"] }) {
  const canSend = useCanSendSounds(call);
  const [ready, setReady] = useState(() => quackAvailable());
  const place = useNoteTargets();
  const label = t("93KE7U");
  useEffect(() => {
    if (!ready && canSend) void loadCatalog().then(() => setReady(quackAvailable()), () => setReady(false));
  }, [ready, canSend]);
  return <button type="button" className="livingDuck wc-focus-ring" style={pinStyle(duck)} aria-label={label}
    disabled={(!ready || !canSend) && !place} onClick={event => {
      if (!event.isTrusted || !canInteract(room)) return;
      void playDefaultSound(call, "1").catch(() => {
        if (room.current()) showToast(t("/a5qY0"), { kind: "error" });
      });
    }} {...place?.(duck, label)}><RoomArt art={duck.art} /></button>;
}

type Props = Pick<RoomProps, "channel" | "room"> & { children: ReactNode };

export function RoomObjects({ room, channel, children }: Props) {
  const [draft, setDraft] = useState<Draft>(null);
  const pad = useRef<HTMLButtonElement>(null);
  const call = useLiveVoice(s => room.joined && room.bucket !== 2 && s.call?.channelId === room.id ? s.call : undefined);
  const privacy = useStreamerMode(hidePersonalInformation);
  const enabled = room.bucket !== 2 && !privacy;
  const full = !!room.data && room.data.notes.size + room.creating.size >= noteLimit;
  const writable = enabled && room.joined && !full;
  useEffect(() => { if (!writable) setDraft(null); }, [writable]);
  if (!room.data) return null;
  const { pad: position, duck } = scenes[room.data.background];
  const caption = t(full ? "k4cbsb" : "lL1Y+d");
  const art = <RoomArt art="7de81684192bd2bffb15960bbbd0c800452981c3c68d45da1eab9bd11d4354ac.png" />;
  function begin(event: MouseEvent) {
    if (!event.isTrusted || !writable || draft || !canInteract(room)) return;
    setDraft(event.detail === 0 ? "keyboard" : "pointer");
  }
  return <Placement mode={writable && typeof draft === "string" ? draft : null} set={setDraft} pad={pad}>
    {children}
    <div role="list" aria-label={t("JYlbK5")}>
      <div role="listitem"><Plant room={room} data={room.data} busy={!!draft} /></div>
      <div role="listitem">{call ? <Duck room={room} call={call} duck={duck} /> :
        <div className="livingDuck" role="img" style={pinStyle(duck)} aria-label={t("93KE7U")}><RoomArt art={duck.art} /></div>}
      </div>
      <div role="listitem">{enabled ?
        <button type="button" ref={pad} className="livingPad wc-focus-ring" aria-label={caption} title={caption} style={pinStyle(position)}
          disabled={!writable} aria-disabled={!!draft || !writable} tabIndex={draft ? -1 : 0} onClick={begin}>{art}</button> :
        <div className="livingPad" style={pinStyle(position)} role="img" aria-label={t("lL1Y+d")}>{art}</div>}
      </div>
    </div>
    {enabled && <Notes room={room} />}
    {writable && draft && typeof draft !== "string" && <NoteEditor channel={channel} room={room} position={draft} close={() => setDraft(null)} />}
  </Placement>;
}
