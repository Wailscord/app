import { useState, type ReactNode } from "react";
import { Button, Clickable, Modal, cx } from "@/components/common";
import type { Channel } from "@/discord/types";
import { t } from "@/i18n";
import { ArrowLargeLeftIcon, ExperimentalCouchIcon, GridSquareIcon, PaintPaletteIcon } from "@/icons";
import { HeaderIcon } from "@/views/channelHeader/HeaderIcon";
import { useRoomView } from "./layout";
import { roomGrid, updateRoom, useLivingRoom, type Room } from "./room";
import { sceneName, scenes, variant, type Background } from "./scene";
import { RoomArt } from "./RoomArt";

function ChooseRoom({ room, close }: { room: Room; close(): void }) {
  const [selected, select] = useState<Background>(() => room.data?.background ?? 0);
  return <Modal title={t("kmzWUc")} subtitle={t("Rqmi9/")} onClose={close} footer={<>
    <Button variant="secondary" onClick={close}>{t("ETE/oC")}</Button>
    <Button disabled={room.saving || room.data?.background === selected} onClick={() => {
      void updateRoom(room, { background: selected });
      close();
    }}>{t("1Qm822")}</Button>
  </>}>
    <div className="livingOptions">
      {([0, 1] as const).map(index => <button key={index} type="button" className={cx("wc-focus-ring body-sm/semibold", selected === index && "selected")}
        onClick={() => select(index)} aria-pressed={selected === index}>
        <RoomArt art={scenes[index].art} />{sceneName(index)}
      </button>)}
    </div>
  </Modal>;
}

export function RoomReturn({ channel, children }: { channel: Channel; children: ReactNode }) {
  const room = useLivingRoom(channel.id, true);
  const grid = useRoomView(s => s.grid);
  if (!room?.data || !grid) return children;
  return <Clickable className="roomReturn" onClick={() => roomGrid(room, false)}>
    <ArrowLargeLeftIcon size="refresh_sm" color="var(--white)" /><h1 className="title body-md/medium">{t("f7g0DK")}</h1>
  </Clickable>;
}

export function RoomControls({ channel }: { channel: Channel }) {
  const room = useLivingRoom(channel.id, true);
  const grid = useRoomView(s => s.grid);
  const [editing, edit] = useState<Room>();
  if (!room?.data) return null;
  return <>
    {variant(room.bucket) && <HeaderIcon icon={PaintPaletteIcon} label={t("ZrN+DT")} onClick={() => edit(room)} />}
    <HeaderIcon icon={grid ? ExperimentalCouchIcon : GridSquareIcon} label={t(grid ? "f7g0DK" : "3jrUBj")} onClick={() => roomGrid(room, !grid)} />
    {editing === room && <ChooseRoom room={room} close={() => edit(undefined)} />}
  </>;
}
