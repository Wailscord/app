export interface NavItem {
  key: string;
  children?: NavItem[];
}

export interface NavState {
  items: NavItem[];
  focusPath: string[];
  hovering: boolean;
}

export type NavAction =
  | { type: "NAVIGATE_UP" }
  | { type: "NAVIGATE_DOWN" }
  | { type: "NAVIGATE_IN" }
  | { type: "NAVIGATE_OUT" }
  | { type: "HOVER"; path: string[] }
  | { type: "LEAVE" }
  | { type: "UPDATE_ITEMS"; items: NavItem[] };

function siblings(state: NavState): NavItem[] | undefined {
  let list: NavItem[] | undefined = state.items;
  for (const key of state.focusPath.slice(0, -1)) list = list?.find((i) => i.key === key)?.children;
  return list;
}

function validPath(items: NavItem[], path: string[]): string[] {
  const out: string[] = [];
  let list: NavItem[] | undefined = items;
  for (const key of path) {
    const item: NavItem | undefined = list?.find((i) => i.key === key);
    if (item == null) break;
    out.push(key);
    list = item.children;
  }
  return out;
}

function step(state: NavState, delta: 1 | -1): NavState {
  const list = siblings(state);
  if (list == null || list.length === 0) return state;
  const key = state.focusPath.at(-1);
  const current = key == null ? -1 : list.findIndex((i) => i.key === key);
  const next = delta === 1 ? (current + 1) % list.length : current <= 0 ? list.length - 1 : current - 1;
  return { ...state, hovering: false, focusPath: [...state.focusPath.slice(0, -1), list[next].key] };
}

export function menuNavReducer(state: NavState, action: NavAction): NavState {
  switch (action.type) {
    case "NAVIGATE_UP":
      return step(state, -1);
    case "NAVIGATE_DOWN":
      return step(state, 1);
    case "NAVIGATE_IN": {
      const item = siblings(state)?.find((i) => i.key === state.focusPath.at(-1));
      const first = item?.children?.[0];
      return first == null ? state : { ...state, hovering: false, focusPath: [...state.focusPath, first.key] };
    }
    case "NAVIGATE_OUT":
      return state.focusPath.length <= 1 ? state : { ...state, hovering: false, focusPath: state.focusPath.slice(0, -1) };
    case "HOVER":
      return { ...state, hovering: true, focusPath: validPath(state.items, action.path) };
    case "LEAVE":
      return state.hovering ? { ...state, hovering: false, focusPath: state.focusPath.slice(0, -1) } : state;
    case "UPDATE_ITEMS":
      return { ...state, items: action.items, focusPath: validPath(action.items, state.focusPath) };
  }
}

export function keyToNavAction(key: string, rtl = false): NavAction | null {
  switch (key) {
    case "ArrowUp":
      return { type: "NAVIGATE_UP" };
    case "ArrowDown":
      return { type: "NAVIGATE_DOWN" };
    case "ArrowRight":
      return { type: rtl ? "NAVIGATE_OUT" : "NAVIGATE_IN" };
    case "ArrowLeft":
      return { type: rtl ? "NAVIGATE_IN" : "NAVIGATE_OUT" };
    default:
      return null;
  }
}
