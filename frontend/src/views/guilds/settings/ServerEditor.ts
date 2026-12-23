import type { Guild } from "@/discord/types";

export interface ServerEditorProps {
  guild: Guild;
  section: string;
  busy: boolean;
  navigate: (tab: string) => void;
  onRule: (name?: string) => void;
  onState: (state: { dirty: boolean; busy: boolean }) => void;
}
