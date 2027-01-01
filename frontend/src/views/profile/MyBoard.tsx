import { useEffect, useId, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { Button, ContextMenu, MenuItem, Modal, Popout, Text, Tooltip, cx } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import type { User } from "@/discord/types";
import { t, tx, type TagHandler } from "@/i18n";
import { CircleInformationIcon, DragIcon, TrashIcon } from "@/icons";
import { loadApplication, useApplications } from "@/stores/applications";
import { useExperimentBucket } from "@/stores/experiments";
import { useLurkingStore } from "@/stores/lurking";
import { useCountryCode, useCurrentUser } from "@/stores/user";
import { snowflake } from "@/utils/snowflake";
import { useClipLibrary, type ClipLibrary } from "@/views/clips/library";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { BoardAppStatus } from "./BoardAppStatus";
import { BoardChoices } from "./BoardChoices";
import { BoardClipsEditor } from "./BoardClipsEditor";
import { BoardGamesEditor } from "./BoardGamesEditor";
import { boardClipLimit, boardKey, gameLimits } from "./boardDraft";
import type { BoardEditor } from "./boardEditor";
import type { ProfileWidget } from "./contentTypes";
import { GameList } from "./ProfileBoard";
import { BoardApplication, useBoardIdentities } from "./ProfileBoardApplication";
import { BoardClips } from "./ProfileBoardClips";
import { widgetName } from "./profileContent";
import { useBoardOrder } from "./useBoardOrder";
import { useWidgetRefresh } from "./widgetRefresh";
import "./myBoard.css";

interface Props {
  editor: BoardEditor;
  user: User;
  scrollToRotation?: boolean;
  highlights?: ReadonlySet<string>;
  onClose: () => void;
}
interface CardProps extends Pick<Props, "editor" | "user"> {
  widget: ProfileWidget;
  identities: ReturnType<typeof useBoardIdentities>;
  library?: ClipLibrary;
  hidden: boolean;
}
const emphasizeHook: TagHandler = (children, key) => <strong key={key}>{children}</strong>;

function hint(data: ProfileWidget["data"]) {
  if (data.type === "application") return;
  if (data.type === "clips_gallery") return data.clips.length ? t("pb2Was", { numClips: boardClipLimit }) : undefined;
  if (data.games.length) return data.type === "favorite_games" ? t("wiXdEa") : t("zR1+0/", { numGames: gameLimits[data.type] });
}

function OwnApplication(props: ComponentProps<typeof BoardApplication>) {
  const refresh = useWidgetRefresh(props.applicationId);
  return <BoardApplication {...props} refresh={refresh} />;
}

function Card({ user, editor, widget, identities, library, hidden, preview = false }: CardProps & { preview?: boolean }) {
  const [actions, setActions] = useState<HTMLSpanElement | null>(null);
  const headingId = useId();
  const { data } = widget;
  const application = data.type === "application";
  const description = !preview && hint(data);
  const heading = (name: ReactNode) => <Text tag="h3" id={headingId} className="up-boardHeading" variant={application ? "body-sm/medium" : "heading-xs/medium"}>{name}</Text>;
  const header = <div className="up-boardEditorHeader"><div>
    {heading(application ? t("EKR8Ps") : widgetName(widget))}
    {description && <Text variant="body-xs/normal" color="text-subtle">{description}</Text>}
  </div>{!preview && <span ref={setActions} />}</div>;
  const edit = (next: ProfileWidget["data"]) => editor.edit(widget, next);
  if (application) return <section className="up-boardWidget up-boardApp" aria-label={t("EKR8Ps")}>
    {!hidden && <OwnApplication widget={widget} applicationId={data.application_id} profile={identities?.get(data.application_id)} title={heading} />}
    <div className="up-boardAppFallback"><Text variant="body-sm/medium">{t("EKR8Ps")}</Text><Text variant="body-sm/normal" color="text-subtle">{t("Yrz9rv")}</Text></div>
    {!hidden && !preview && identities && <BoardAppStatus applicationId={data.application_id} hasData={identities.has(data.application_id)} />}
  </section>;
  return <section className="up-boardWidget" aria-labelledby={headingId}>
    {header}
    {data.type === "clips_gallery" ? preview ? <BoardClips clips={data.clips} heading={null} /> :
      <BoardClipsEditor clips={data.clips} editor={editor} library={library} headerActions={actions} newWidget={!snowflake(widget.id)}
        onChange={(clips) => edit({ ...data, clips })} /> : preview ? <GameList data={data} user={user} /> :
      <BoardGamesEditor data={data} disabled={editor.pending} onChange={edit} newWidget={!snowflake(widget.id)} headerActions={actions} saved={editor.saved ?? []} />}
  </section>;
}

function Remove({ close, ...props }: CardProps & { close: () => void }) {
  return <Modal title={t("Mm07Yc")} subtitle={t("x+djI4", { helpUrl: "https://support.discord.com" })} onClose={close} footer={<>
    <Button variant="secondary" onClick={close}>{t("ETE/oC")}</Button>
    <Button variant="danger" disabled={!props.editor.writable} onClick={() => { props.editor.remove(props.widget); close(); }}>{t("Mm07Yc")}</Button>
  </>}>
    <div className="up-board up-boardRemoval" inert><Card {...props} preview /></div>
    <Text variant="body-sm/normal" color="text-subtle" className="up-boardRemoveHint">{t("bQNGeT")}</Text>
  </Modal>;
}

function Row({ index, order, entrance, ...props }: CardProps & { index: number; entrance?: "now" | "delayed"; order: ReturnType<typeof useBoardOrder<ProfileWidget>> }) {
  const { editor, widget, hidden } = props;
  const [confirm, setConfirm] = useState(false);
  const [keyboard, setKeyboard] = useState(false);
  const description = useId();
  const application = widget.data.type === "application";
  const id = !hidden && widget.data.type === "application" ? widget.data.application_id : undefined;
  useEffect(() => { if (id) void loadApplication(id).catch(() => undefined); }, [id]);
  const widgetTitle = useApplications(() => (application && hidden ? null : widgetName(widget)) ?? t("EKR8Ps"));
  const tip = <div className="up-boardDragTip">
    <span>{tx(keyboard ? "zvln/l" : "7cdwhg", { emphasizeHook })}</span><span>{tx("4e0rM4", { emphasizeHook })}</span>
  </div>;
  return <div className="up-ownerRow" data-entrance={entrance} data-widget-type={widget.data.type} role="group" aria-label={t("YLczh4", { positionNumber: index + 1 })} {...order.target(index)}>
    <Tooltip text={tip} labelChild={false}><span className="up-ownerGrip">
      <Popout renderPopout={({ closePopout }) => <ContextMenu inline onClose={closePopout} aria-label={t("xpSHSk")}>
        <MenuItem id="remove-widget" label={t("Mm07Yc")} icon={TrashIcon} color="danger" disabled={!editor.writable}
          action={(event) => event?.shiftKey ? editor.remove(widget) : setConfirm(true)} />
      </ContextMenu>}>
        <button type="button" className="up-ownerHandle wc-focus-ring" aria-label={t("HWNJJN", { widgetTitle })}
          onFocus={(event) => setKeyboard(event.currentTarget.matches(":focus-visible"))} onBlur={() => setKeyboard(false)}
          aria-describedby={description} aria-haspopup="menu" disabled={!editor.writable} {...order.handle(index)}>
          <DragIcon size="sm" color="currentColor" />
        </button>
      </Popout>
    </span></Tooltip>
    <span id={description} className="up-ownerLive">{t("bsuqFn")}</span>
    <Card {...props} />
    {confirm && <Remove {...props} close={() => setConfirm(false)} />}
  </div>;
}

function Widgets({ user, editor, scrollToRotation, highlights, onClose }: Props) {
  const list = useRef<HTMLDivElement>(null);
  const target = useRef(scrollToRotation);
  const { widgets, writable, update } = editor;
  const hidden = useStreamerMode(hidePersonalInformation);
  const reduced = useReducedMotion();
  const friendsOnly = useCountryCode() === "GB" && user.nsfw_allowed === false;
  const [added, setAdded] = useState<{ key: string; fromPicker: boolean }>();
  const identities = useBoardIdentities(user.id, widgets, hidden);
  const clips = useClipLibrary();
  const setter = useExperimentBucket("2026-07-clips-on-profile-setter") === 1;
  const sessionId = useLurkingStore((state) => state.sessionId);
  const library = !hidden && sessionId && user.premium_type === 2 && clips.available ? clips : undefined;
  const offerClips = !!library && setter;
  const order = useBoardOrder(widgets, !writable, update, "vertical");
  useLayoutEffect(() => {
    if (!target.current || !editor.dirty) return;
    target.current = false;
    list.current?.querySelector('[data-widget-type="current_games"]')?.scrollIntoView({ block: "nearest" });
  }, [editor.dirty]);
  return <BoardChoices widgets={widgets} offerClips={offerClips} highlights={highlights} disabled={!writable} closeBoard={() => {
      if (!editor.canLeave(onClose)) return false;
      onClose();
    }} onAdd={(data, fromPicker) => {
      const keyboard = document.activeElement?.matches(":focus-visible");
      setAdded({ key: boardKey(data), fromPicker });
      editor.add(data);
      if (keyboard) order.focus(0);
    }}>
    {friendsOnly && <div className="up-boardPrivacy"><CircleInformationIcon size="xs" /><Text variant="body-xs/normal" color="text-muted">{t("7blcz6")}</Text></div>}
    {widgets.length > 0 && <div ref={list} className={cx("up-board up-ownerBoard", !reduced && "up-boardMotion")} aria-busy={editor.pending}>
      {widgets.map((widget, index) => <Row key={widget.id} {...{ user, editor, widget, index, identities, hidden, order }}
        entrance={added?.key === boardKey(widget.data) && !snowflake(widget.id) ? added.fromPicker ? "delayed" : "now" : undefined}
        library={setter || snowflake(widget.id) ? library : undefined} />)}
      <span className="up-ownerLive" role="status">{order.destination != null && t("YLczh4", { positionNumber: order.destination + 1 })}</span>
    </div>}
  </BoardChoices>;
}

export function MyBoard(props: Props) {
  const generation = useLurkingStore((state) => state.connected ? state.generation : null);
  const owner = useCurrentUser();
  return generation != null && owner && owner.id === props.user.id && props.editor.profile?.user.id === owner.id && props.editor.saved ?
    <Widgets key={`${generation}:${owner.id}`} {...props} user={owner} /> :
    <Text role="alert" color="text-subtle" variant="body-sm/normal">{t("Yrz9rv")}</Text>;
}
