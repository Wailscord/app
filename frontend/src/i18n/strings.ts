import type { MessageKey } from "./keys";

export const S = {
  EDITED: "C8sXIM",
  EDITED_TOOLTIP: "CDzOFd",
  SPOILER: "F+x38C",
  UNKNOWN_ROLE: "YV4F/n",
  UNKNOWN_USER: "sKdZ6U",
  UNKNOWN_CHANNEL: "zLZPmk",
  NO_ACCESS: "/YzI63",
  STATIC_ROUTE_GUIDE: "VbpLyU",
  STATIC_ROUTE_BROWSE: "et6wav",
  STATIC_ROUTE_CUSTOMIZE: "h9mGOP",
  STATIC_ROUTE_LINKED_ROLES: "ghtnss",
  MEMBER_LIST_ONLINE: "WbGtnH",
  MEMBER_LIST_OFFLINE: "Vv0abJ",
  MEMBER_LIST_UNKNOWN: "UQMV/E",
  TYPING_ONE: "lJ9sZX",
  TYPING_TWO: "rB0CUa",
  TYPING_THREE: "StKThj",
  TYPING_SEVERAL: "uVDhqZ",
  MESSAGE_USER_PLACEHOLDER: "0ZQw/X",
} as const satisfies Record<string, MessageKey>;
