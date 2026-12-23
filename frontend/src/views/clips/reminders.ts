import { create } from "zustand";
import { useClipSettings } from "./clipSettings";
import type { LocalClip } from "./library";

interface Game { applicationId?: string; applicationName: string }
interface Recap { game: Game; ids: readonly string[]; until: number }
interface Reminders { bar?: Game; hidden?: string; saved: readonly string[]; recap?: Recap }

const RECAP_TIME = 60_000;
export const useClipReminders = create<Reminders>(() => ({ saved: [] }));
const gameKey = ({ applicationId, applicationName }: Game) => applicationId ?? applicationName;

export function clipSaved(clip: LocalClip, game: Game | undefined) {
  if (!game) return;
  const { saved, hidden } = useClipReminders.getState();
  const bar = useClipSettings.getState().remindersEnabled && hidden !== gameKey(game) ? game : undefined;
  useClipReminders.setState({ saved: [clip.id, ...saved], bar, recap: undefined });
}
export function hideClipBar() {
  const { bar } = useClipReminders.getState();
  useClipReminders.setState({ bar: undefined, hidden: bar && gameKey(bar) });
}
export function clipSessionEnded(game: Game | undefined) {
  const { saved } = useClipReminders.getState();
  const recap = game && saved.length && useClipSettings.getState().remindersEnabled ? { game, ids: saved, until: Date.now() + RECAP_TIME } : undefined;
  useClipReminders.setState({ bar: undefined, hidden: undefined, saved: [], recap });
}
export const dismissRecap = () => useClipReminders.setState({ recap: undefined });
