import { Button, Clickable, Text, Tooltip } from "@/components/common";
import { useDeadline } from "@/components/common/useDeadline";
import { t } from "@/i18n";
import { XSmallIcon } from "@/icons";
import { openModal } from "@/views/menus/shared";
import { useQuestBarEmpty } from "@/views/quests/QuestBar";
import { GalleryModal } from "./AccountClips";
import { openEditor } from "./ClipGallery";
import { ClipStill } from "./ClipStill";
import { clipName } from "./browse";
import { useClipLibrary, type ClipSession, type LocalClip } from "./library";
import { dismissRecap, hideClipBar, useClipReminders } from "./reminders";
import "./clipReminders.css";

const TILES = 4, STACK = 3;
const gallery = (owner: ClipSession, id?: string) => openModal((close) => <GalleryModal owner={owner} initialId={id} close={close} />);

function RecentClips({ owner, clips }: { owner: ClipSession; clips: readonly LocalClip[] }) {
  const more = clips.length > TILES ? clips.length - TILES + 1 : 0;
  return <section className="clipBar" aria-label={t("zfTWDE")}>
    <header><Text variant="body-xs/medium" color="text-muted" lineClamp={1}>{t("zfTWDE")}</Text>
      <Tooltip text={t("7qFphk")}><Button variant="icon-only" size="small" icon={XSmallIcon} aria-label={t("7qFphk")} onClick={hideClipBar} /></Tooltip></header>
    <div className="clipBarTiles">{clips.slice(0, TILES).map((clip, index) => {
      const last = more > 0 && index === TILES - 1;
      return <Clickable key={clip.id} className="clipBarTile" aria-label={last ? t("V472rn") : `${t("bt75uw")} ${clipName(clip)}`}
        onClick={() => last ? gallery(owner) : openEditor(owner, clip)}><ClipStill clip={clip} owner={owner} />
        {last && <Text tag="span" variant="body-sm/medium" color="none" className="clipBarMore">+{more}</Text>}</Clickable>;
    })}</div>
  </section>;
}

function Recap({ owner, clips, name }: { owner: ClipSession; clips: readonly LocalClip[]; name: string }) {
  return <section className="clipRecap" role="status">
    <Tooltip text={t("WAI6xu")}><Button variant="icon-only" size="small" icon={XSmallIcon} className="clipRecapClose" aria-label={t("9CE7R5")} onClick={dismissRecap} /></Tooltip>
    <Clickable className="clipRecapStack" aria-label={t("V472rn")} onClick={() => { gallery(owner); dismissRecap(); }}>
      {clips.slice(0, STACK).map((clip) => <ClipStill key={clip.id} clip={clip} owner={owner} />)}
    </Clickable>
    <Text variant="body-sm/semibold" color="text-strong" lineClamp={1}>{name}</Text>
    <Text variant="body-xs/normal" color="text-muted">{t("2rwMjL", { count: clips.length })}</Text>
  </section>;
}

export function ClipReminders() {
  const { bar, saved, recap } = useClipReminders();
  const library = useClipLibrary(!!bar || !!recap), free = useQuestBarEmpty();
  useDeadline(recap?.until ?? Infinity);
  const { owner } = library;
  if (!owner) return null;
  const pick = (ids: readonly string[]) => library.clips.filter(({ id }) => ids.includes(id));
  const ended = recap && recap.until > Date.now() ? pick(recap.ids) : [];
  if (recap && ended.length && free) return <Recap owner={owner} clips={ended} name={recap.game.applicationName} />;
  const recent = bar ? pick(saved) : [];
  return recent.length ? <RecentClips owner={owner} clips={recent} /> : null;
}
