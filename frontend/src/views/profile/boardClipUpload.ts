import { uploadBoardClip } from "@/views/clips/library";
import { fetchWidgetGames } from "@/views/guildSpace/widgets/actions";
import { boardClipGame, type BoardClipChoice } from "./boardClipChoices";
import { validClipFilename } from "./boardDraft";

export async function prepareBoardClip({ clip, game }: BoardClipChoice, signal: AbortSignal, current: () => boolean) {
  signal.throwIfAborted();
  if (!current()) return;
  const id = clip.applicationId;
  const refreshed = await fetchWidgetGames([id]);
  signal.throwIfAborted();
  if (!current()) return;
  if (boardClipGame(id, refreshed.get(id))?.id !== game.id) throw new Error("This clip is no longer eligible for the Board.");
  const filename = await uploadBoardClip(clip, signal);
  signal.throwIfAborted();
  if (!current()) return;
  if (!validClipFilename(filename)) throw new Error("Discord did not confirm the clip upload.");
  return filename;
}
