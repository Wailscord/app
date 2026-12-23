import type * as Published from "../../../extension-api";
import {
  Avatar, Button, Checkbox, ConfirmModal, ContextMenu, CopyButton, EmptyState, Field, FormDivider, FormItem, FormSection, FormText, FormTitle,
  Heading, Modal, Popout, RadioGroup, Scroller, SearchBar, Select, Slider, Spinner, Switch, TabBar, Text, TextArea, TextInput, Tooltip, cx,
  useFieldIds,
} from "@/components/common";
import { useDeadline } from "@/components/common/useDeadline";
import { ChannelType } from "@/discord/types";
import { getLocale } from "@/i18n";
import { contentLink as linkProps } from "@/markdown/links";
import { isInterviewChannel, isPrivateChannel, isThread, supportsChannelApp } from "@/stores/channel";
import { formatDate, formatElapsed } from "@/utils/dates";
import { userTag } from "@/utils/names";
import { Permissions } from "@/utils/permissions";
import { timestampFromId } from "@/utils/snowflake";
import type { Activate } from "../api";
import { useData } from "../data";
import { useStreamerMode } from "../streamerMode";
import { useMessage } from "../useMessage";

const defineExtension = (activate: Activate) => activate;

const client = {
  Avatar, Button, ChannelType, Checkbox, ConfirmModal, ContextMenu, CopyButton, EmptyState, Field, FormDivider, FormItem, FormSection, FormText,
  FormTitle, Heading, Modal, Permissions, Popout, RadioGroup, Scroller, SearchBar, Select, Slider, Spinner, Switch, TabBar, Text, TextArea,
  TextInput, Tooltip, cx, defineExtension, formatDate, formatElapsed, getLocale, isInterviewChannel, isPrivateChannel, isThread, linkProps,
  supportsChannelApp, timestampFromId, useData, useDeadline, useFieldIds, useMessage, useStreamerMode, userTag,
};
client satisfies typeof Published;

export {
  Avatar, Button, ChannelType, Checkbox, ConfirmModal, ContextMenu, CopyButton, EmptyState, Field, FormDivider, FormItem, FormSection, FormText,
  FormTitle, Heading, Modal, Permissions, Popout, RadioGroup, Scroller, SearchBar, Select, Slider, Spinner, Switch, TabBar, Text, TextArea,
  TextInput, Tooltip, cx, defineExtension, formatDate, formatElapsed, getLocale, isInterviewChannel, isPrivateChannel, isThread, linkProps,
  supportsChannelApp, timestampFromId, useData, useDeadline, useFieldIds, useMessage, useStreamerMode, userTag,
};
