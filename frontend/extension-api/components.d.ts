import type {
  ButtonHTMLAttributes, ComponentType, ElementType, HTMLAttributes, InputHTMLAttributes, KeyboardEvent, MouseEvent, ReactElement, ReactNode, Ref,
  RefObject, TextareaHTMLAttributes,
} from "react";
import type { IconProps } from "./icons";
import type { StickerItem } from "./discord";

export type { IconProps };

export type ButtonVariant =
  | "brand" | "secondary" | "danger" | "success" | "link" | "transparent" | "critical-secondary" | "icon-only" | "overlay-primary" | "overlay-secondary";

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type"> {
  variant?: ButtonVariant;
  size?: "tiny" | "small" | "medium" | "large";
  /** Shows dots and ignores clicks. */
  submitting?: boolean;
  fullWidth?: boolean;
  type?: "button" | "submit" | "reset";
  icon?: ComponentType<IconProps>;
  iconPosition?: "start" | "end";
  ref?: Ref<HTMLButtonElement>;
  children?: ReactNode;
}
/** A button in Discord's style. */
export declare function Button(props: ButtonProps): ReactElement;

export interface IconButtonProps {
  /** Says what the button does, for screen readers and as a hint. */
  label: string;
  /** Set it for a button that turns something on and off. */
  pressed?: boolean;
  disabled?: boolean;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
  onContextMenu?: (event: MouseEvent<HTMLButtonElement>) => void;
  /** An icon of 20 pixels. */
  children: ReactNode;
}
/** A button for the slot `composer.buttons`. */
export declare function ComposerButton(props: IconButtonProps): ReactElement;
/** A button for the slot `message.toolbar`. */
export declare function MessageButton(props: IconButtonProps): ReactElement;
/** A button for the slot `attachment.text`. */
export declare function FileButton(props: IconButtonProps): ReactElement;
/** A button for the slot `attachment.actions`. */
export declare function AttachmentButton(props: IconButtonProps): ReactElement;
/** A button for the slot `upload.actions`. */
export declare function UploadButton(props: IconButtonProps): ReactElement;

export interface StickerImageProps {
  sticker: StickerItem;
  /** Width and height in pixels. */
  size: number;
  /** Whether an animated sticker moves. */
  play?: boolean;
}
/** The picture of a sticker, in every format. */
export declare function StickerImage(props: StickerImageProps): ReactElement;

export interface CopyButtonProps {
  /** What it copies. */
  text: string;
  /** The visible label. Without one the button shows only an icon. */
  label?: string;
  variant?: ButtonVariant;
  size?: "tiny" | "small" | "medium" | "large";
  className?: string;
  onCopy?: () => void;
}
/** A button that copies text and says so. */
export declare function CopyButton(props: CopyButtonProps): ReactElement;

export interface CheckboxProps {
  checked: boolean;
  onChange?: (checked: boolean) => void;
  disabled?: boolean;
  description?: ReactNode;
  className?: string;
  "aria-label"?: string;
  children?: ReactNode;
}
/** A checkbox with its label as children. */
export declare function Checkbox(props: CheckboxProps): ReactElement;

export interface SwitchProps {
  checked: boolean;
  onChange?: (checked: boolean) => void;
  disabled?: boolean;
  id?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
  className?: string;
}
/** An on/off switch. */
export declare function Switch(props: SwitchProps): ReactElement;

export interface RadioOption<V extends string> {
  value: V;
  label: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
}
export interface RadioGroupProps<V extends string> {
  options: RadioOption<V>[];
  value: V | null;
  onChange: (value: V) => void;
  disabled?: boolean;
  "aria-label"?: string;
  className?: string;
}
/** A list of options with one selected. */
export declare function RadioGroup<V extends string>(props: RadioGroupProps<V>): ReactElement;

export interface SelectOption<V extends string> {
  value: V;
  label: ReactNode;
  disabled?: boolean;
}
export interface SelectProps<V extends string> {
  options: SelectOption<V>[];
  value: V | null | undefined;
  onChange: (value: V) => void;
  placeholder?: string;
  disabled?: boolean;
  fullWidth?: boolean;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  className?: string;
}
/** A dropdown. */
export declare function Select<V extends string>(props: SelectProps<V>): ReactElement;

export interface SliderProps {
  value: number;
  /** Runs for every step while the pointer moves. */
  onChange: (value: number) => void;
  /** Runs when the pointer lets go. */
  onChangeEnd?: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  "aria-label"?: string;
  "aria-valuetext"?: string;
  className?: string;
}
/** A slider for a number. */
export declare function Slider(props: SliderProps): ReactElement;

type NativeInput = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "size" | "prefix">;
export interface TextInputProps extends NativeInput {
  value?: string;
  onChange?: (value: string) => void;
  label?: ReactNode;
  description?: ReactNode;
  helperText?: ReactNode;
  error?: ReactNode;
  prefix?: ReactNode;
  trailing?: ReactNode;
  size?: "sm" | "md";
  inputRef?: Ref<HTMLInputElement>;
  fullWidth?: boolean;
}
/** A one-line text field with an optional label and error. */
export declare function TextInput(props: TextInputProps): ReactElement;

type NativeTextArea = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange">;
export interface TextAreaProps extends NativeTextArea {
  value?: string;
  onChange?: (value: string) => void;
  label?: ReactNode;
  description?: ReactNode;
  helperText?: ReactNode;
  error?: ReactNode;
  /** Grows with its text. */
  autosize?: boolean;
  showCharacterCount?: boolean;
  textAreaRef?: Ref<HTMLTextAreaElement>;
}
/** A text field for several lines. */
export declare function TextArea(props: TextAreaProps): ReactElement;

export interface SearchBarProps {
  query: string;
  onChange: (query: string) => void;
  onClear?: () => void;
  placeholder?: string;
  size?: "sm" | "md";
  autoFocus?: boolean;
  className?: string;
  "aria-label"?: string;
}
/** A search field with a button that clears it. */
export declare function SearchBar(props: SearchBarProps): ReactElement;

export interface FieldIds {
  controlId: string;
  labelId: string;
  descriptionId: string;
  errorId: string;
}
/** IDs that connect a `Field` with the control inside it. */
export declare function useFieldIds(): FieldIds;
export interface FieldProps {
  ids: FieldIds;
  label?: ReactNode;
  description?: ReactNode;
  error?: ReactNode;
  helperText?: ReactNode;
  required?: boolean;
  disabled?: boolean;
  layout?: "vertical" | "horizontal";
  className?: string;
  children: ReactNode;
}
/** A label, description and error around a control of your own. */
export declare function Field(props: FieldProps): ReactElement;

export interface FormSectionProps {
  title?: ReactNode;
  className?: string;
  children?: ReactNode;
}
/** A titled part of a settings page. */
export declare function FormSection(props: FormSectionProps): ReactElement;
export interface FormItemProps {
  title?: ReactNode;
  description?: ReactNode;
  required?: boolean;
  disabled?: boolean;
  error?: ReactNode;
  className?: string;
  children?: ReactNode;
}
/** A titled control in a form. */
export declare function FormItem(props: FormItemProps): ReactElement;
export interface FormTitleProps {
  required?: boolean;
  disabled?: boolean;
  error?: ReactNode;
  htmlFor?: string;
  id?: string;
  className?: string;
  children?: ReactNode;
}
/** The small title above a control. */
export declare function FormTitle(props: FormTitleProps): ReactElement;
export interface FormTextProps {
  type?: "description" | "label" | "placeholder" | "error" | "success";
  disabled?: boolean;
  className?: string;
  children?: ReactNode;
}
/** Explaining text in a form. */
export declare function FormText(props: FormTextProps): ReactElement;
/** A line between parts of a form. */
export declare function FormDivider(props: { className?: string }): ReactElement;

type Weight = "normal" | "medium" | "semibold";
export type TextVariant =
  | `body-${"xs" | "sm" | "md" | "lg"}/${Weight}`
  | `heading-${"xs" | "sm" | "md" | "lg" | "xl" | "xxl"}/${"medium" | "semibold"}`;
export interface TextProps extends Omit<HTMLAttributes<HTMLElement>, "color"> {
  /** Size and weight. Defaults to "body-md/normal". */
  variant?: TextVariant;
  /** Name of a design token such as "text-muted" or "text-feedback-critical", or a CSS color. */
  color?: string;
  tag?: ElementType;
  /** Cuts the text after this many lines. */
  lineClamp?: number;
  tabularNumbers?: boolean;
  children?: ReactNode;
}
/** Text in one of Discord's styles. */
export declare function Text(props: TextProps): ReactElement;
export interface HeadingProps extends Omit<HTMLAttributes<HTMLHeadingElement>, "color"> {
  variant: `heading-${"xs" | "sm" | "md" | "lg" | "xl" | "xxl"}/${"medium" | "semibold"}`;
  color?: string;
  level?: 1 | 2 | 3 | 4 | 5 | 6;
  children?: ReactNode;
}
/** A heading. */
export declare function Heading(props: HeadingProps): ReactElement;

export interface ModalProps {
  title?: ReactNode;
  subtitle?: ReactNode;
  /** Runs after the closing animation. Remove the dialog here. */
  onClose: () => void;
  /** Runs as soon as the dialog starts to close, for example to cancel a request. */
  onClosing?: () => void;
  size?: "small" | "medium" | "large" | "dynamic" | "xxl";
  /** Usually buttons. */
  footer?: ReactNode;
  /** Whether Escape and a click outside close it. Defaults to true. */
  dismissable?: boolean;
  bodyRef?: RefObject<HTMLDivElement | null>;
  className?: string;
  "aria-label"?: string;
  children?: ReactNode;
}
/** A dialog to return from the function you pass to `ctx.ui.openModal`. */
export declare function Modal(props: ModalProps): ReactNode;
export interface ConfirmModalProps {
  title: ReactNode;
  subtitle?: ReactNode;
  children?: ReactNode;
  confirmText?: string;
  cancelText?: string;
  variant?: "brand" | "danger";
  /** The dialog stays open until a returned promise settles. */
  onConfirm: () => void | Promise<void>;
  onClose: () => void;
}
/** A dialog that asks before something happens. */
export declare function ConfirmModal(props: ConfirmModalProps): ReactNode;

export interface TooltipProps {
  text: ReactNode;
  position?: "top" | "bottom" | "left" | "right";
  color?: "primary" | "grey" | "brand" | "green" | "red";
  /** Milliseconds before it shows. */
  delay?: number;
  children: ReactElement;
}
/** A hint that shows while the pointer is over its child. */
export declare function Tooltip(props: TooltipProps): ReactNode;

export interface PopoutProps {
  renderPopout: (props: { closePopout: () => void }) => ReactNode;
  position?: "top" | "bottom" | "left" | "right";
  align?: "left" | "center" | "right" | "top" | "bottom";
  /** Whether the panel shows. Leave it out to toggle it on click. */
  shouldShow?: boolean;
  onRequestOpen?: () => void;
  onRequestClose?: () => void;
  children: ReactElement<{ onClick?: (event: MouseEvent<HTMLElement>) => void; ref?: Ref<HTMLElement>; "aria-expanded"?: boolean }>;
}
/** A floating panel beside its child. */
export declare function Popout(props: PopoutProps): ReactNode;

interface MenuEntryBase {
  id: string;
  label?: ReactNode;
  subtext?: ReactNode;
  disabled?: boolean;
  color?: "default" | "danger" | "brand" | "premium" | "success";
}
export type MenuEntry =
  | MenuEntryBase & { type: "item"; icon?: ComponentType<IconProps>; action?: (event?: MouseEvent | KeyboardEvent) => void; keepOpen?: boolean; children?: MenuEntry[] }
  | MenuEntryBase & { type: "checkbox" | "radio"; checked: boolean; action: () => void }
  | { type: "separator"; id?: string }
  | { type: "group"; id?: string; label?: ReactNode; items: MenuEntry[] };
export interface ContextMenuProps {
  items?: MenuEntry[];
  onClose: () => void;
  /** Shows the menu in place, for use inside a `Popout`. */
  inline?: boolean;
  "aria-label"?: string;
  className?: string;
}
/** A menu with keyboard support. */
export declare function ContextMenu(props: ContextMenuProps): ReactNode;

export interface TabBarItem {
  id: string;
  label: ReactNode;
  disabled?: boolean;
  "aria-label"?: string;
}
export interface TabBarProps {
  items: TabBarItem[];
  selected: string;
  onSelect: (id: string) => void;
  type?: "top" | "top-pill" | "side";
  className?: string;
  "aria-label"?: string;
}
/** Tabs above or beside their content. */
export declare function TabBar(props: TabBarProps): ReactElement;

export interface MessageTextProps {
  text: string;
  /** Resolves mentions for this channel. */
  channelId?: string;
}
/** Text with the formatting, mentions and emoji of a message. */
export declare function MessageText(props: MessageTextProps): ReactElement;

export interface ScrollerProps extends HTMLAttributes<HTMLDivElement> {
  type?: "thin" | "auto" | "none";
  /** Hides the scrollbar until the pointer is over it. */
  fade?: boolean;
  orientation?: "vertical" | "horizontal" | "both";
  ref?: Ref<HTMLDivElement>;
  children?: ReactNode;
}
/** A scrolling area with Discord's scrollbar. */
export declare function Scroller(props: ScrollerProps): ReactElement;

export interface AvatarProps {
  src: string | null | undefined;
  size?: 16 | 20 | 24 | 32 | 40 | 44 | 48 | 56 | 72 | 80 | 96 | 120;
  status?: "online" | "idle" | "dnd" | "offline" | "streaming" | null;
  "aria-label"?: string;
  className?: string;
}
/** A round picture with an optional status. */
export declare function Avatar(props: AvatarProps): ReactElement;

/** Highlighted code for a `<pre>`. The language is a name or a file extension such as "ts". */
export declare function Code(props: { text: string; language: string; className?: string }): ReactElement;

/** A loading animation. */
export declare function Spinner(props: { type?: "wanderingCubes" | "chasingDots" | "pulsingEllipsis" | "spinningCircle"; className?: string }): ReactElement;

export interface EmptyStateProps {
  title?: ReactNode;
  children?: ReactNode;
  className?: string;
}
/** Text for an empty list. */
export declare function EmptyState(props: EmptyStateProps): ReactElement;
