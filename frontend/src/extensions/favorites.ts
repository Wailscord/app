import { loadPickerSettings, orderFavoriteEmojis } from "@/views/expression/pickerSettings";
import type { ExtensionContext } from "./api";

export const favorites: ExtensionContext["favorites"] = { load: loadPickerSettings, setEmojiOrder: orderFavoriteEmojis };
