import { createContext, useContext, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";

const Query = createContext<[string, Dispatch<SetStateAction<string>>] | null>(null);

export function PickerSearch({ children }: { children: ReactNode }) {
  const state = useState("");
  return <Query value={state}>{children}</Query>;
}

export function usePickerQuery(initial = "") {
  const shared = useContext(Query);
  const local = useState(initial);
  return shared ?? local;
}
