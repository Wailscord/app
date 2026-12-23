import { createElement } from "react";
import type * as Published from "../../../extension-api";
import {
  Avatar, Button, Checkbox, ConfirmModal, ContextMenu, CopyButton, EmptyState, Field, FormDivider, FormItem, FormSection, FormText, FormTitle,
  Heading, Modal, Popout, RadioGroup, Scroller, SearchBar, Select, Slider, Spinner, Switch, TabBar, Text, TextArea, TextInput, Tooltip, cx,
  useFieldIds,
} from "@/components/common";
import { useDeadline } from "@/components/common/useDeadline";
import { ChannelType, type StickerItem } from "@/discord/types";
import { getLocale } from "@/i18n";
import { contentLink as linkProps } from "@/markdown/links";
import { isInterviewChannel, isPrivateChannel, isThread, supportsChannelApp } from "@/stores/channel";
import { proxied } from "@/platform/native";
import { emojiImageURL } from "@/markdown";
import { Code } from "@/markdown/Code";
import { emojiURL, stickerURL } from "@/utils/cdn";
import { formatDate, formatElapsed } from "@/utils/dates";
import { userTag } from "@/utils/names";
import { Permissions } from "@/utils/permissions";
import { timestampFromId } from "@/utils/snowflake";
import { AttachmentButton } from "@/views/chat/accessories/AttachmentButtons";
import { FileButton } from "@/views/chat/accessories/TextAttachment";
import { MessageButton } from "@/views/chat/message/Toolbar";
import { ComposerButton } from "@/views/composer/Buttons";
import { UploadButton } from "@/views/composer/Uploads";
import { StickerImage as ClientSticker } from "@/views/expression/StickerImage";
import type { Activate } from "../api";
import { useData } from "../data";
import { useStreamerMode } from "../streamerMode";
import { useMessage } from "../useMessage";
import { MessageText } from "./MessageText";

const emojiUrl = (key: string, { animated = false, size }: { animated?: boolean; size?: number } = {}) =>
  /^\d{17,20}$/.test(key) ? emojiURL(key, animated, size) : emojiImageURL(key);
const stickerUrl = (sticker: Pick<StickerItem, "id" | "format_type">, size?: number) => stickerURL(sticker, size);
const mediaUrl = (url: string) => proxied(url) ?? url;

const StickerImage = ({ sticker, size, play = false }: Published.StickerImageProps) => createElement(ClientSticker, { sticker, size, play });

const defineExtension = (activate: Activate) => activate;

const client = {
  AttachmentButton, Avatar, Button, ChannelType, Checkbox, Code, ComposerButton, ConfirmModal, ContextMenu, CopyButton, EmptyState, Field, FileButton, FormDivider, FormItem, FormSection, FormText,
  FormTitle, Heading, MessageButton, MessageText, Modal, Permissions, Popout, RadioGroup, Scroller, SearchBar, Select, Slider, Spinner, Switch, TabBar, Text, TextArea,
  TextInput, Tooltip, cx, defineExtension, emojiUrl, formatDate, formatElapsed, getLocale, isInterviewChannel, isPrivateChannel, isThread, linkProps, mediaUrl,
  StickerImage, stickerUrl, supportsChannelApp, timestampFromId, UploadButton, useData, useDeadline, useFieldIds, useMessage, useStreamerMode, userTag,
};
client satisfies typeof Published;

export {
  AttachmentButton, Avatar, Button, ChannelType, Checkbox, Code, ComposerButton, ConfirmModal,
 ContextMenu, CopyButton, EmptyState, Field, FileButton, FormDivider, FormItem, FormSection, FormText,
  FormTitle, Heading, MessageButton, MessageText, Modal, Permissions, Popout, RadioGroup, Scroller, SearchBar, Select, Slider, Spinner, Switch, TabBar, Text, TextArea,
  TextInput, Tooltip, cx, defineExtension, emojiUrl, formatDate, formatElapsed, getLocale, isInterviewChannel, isPrivateChannel, isThread, linkProps, mediaUrl,
  StickerImage, stickerUrl, supportsChannelApp, 
timestampFromId, UploadButton, useData, useDeadline, useFieldIds, useMessage, useStreamerMode, userTag,
};
