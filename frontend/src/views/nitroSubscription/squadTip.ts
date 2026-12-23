import { create } from "zustand";
import { on } from "@/stores/dispatcher";

export const useSquadTip = create(() => ({ shown: false }));
on("LOGOUT", () => useSquadTip.setState({ shown: false }));
