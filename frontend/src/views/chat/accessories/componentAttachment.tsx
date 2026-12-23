import type { Message, Attachment } from "@/discord/types";
import { AttachmentFlags } from "../constants";
import { ComponentMedia } from "./components";

export function componentAttachment(media: ComponentMedia, index: number, message: Message, description?: string, spoiler?: boolean): Attachment {
    if (media.url.startsWith("attachment://")) {
        const name = media.url.slice("attachment://".length);
        const attachment = message.attachments.find((item) => item.filename === name || item.id === name);
        if (attachment) return { ...attachment, description: description ?? attachment.description, flags: (attachment.flags ?? 0) | (media.flags ?? 0) | (spoiler ? AttachmentFlags.IS_SPOILER : 0) };
    }
    return { id: `${index}`, filename: media.url.split("/").at(-1)?.split("?")[0] ?? "image.png", size: 0, url: media.url, proxy_url: media.proxy_url ?? media.url, width: media.width ?? 400, height: media.height ?? 300, description, flags: (media.flags ?? 0) | (spoiler ? AttachmentFlags.IS_SPOILER : 0), content_type: media.content_type };
}
