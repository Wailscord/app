// myoo-ignore-file: duplicated-block
import { icon, layeredIcon } from './icon';

export const CameraIcon = icon(({ color, colorClass }) => (
  <>
    <path fill={color} d="M15 13a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" className={colorClass} />
    <path fill={color} fillRule="evenodd" d="M7.17 4.66A3 3 0 0 1 9.85 3h4.3a3 3 0 0 1 2.68 1.66c.34.69.94 1.34 1.71 1.34H20a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H4a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3h1.46c.77 0 1.37-.65 1.71-1.34ZM17 13a5 5 0 1 1-10 0 5 5 0 0 1 10 0Z" clipRule="evenodd" className={colorClass} />
  </>
));

export const CameraSwapIcon = icon(({ color, colorClass }) => (
  <>
    <path fill={color} fillRule="evenodd" d="M8.62 4.51A2 2 0 0 1 10.56 3h2.88a2 2 0 0 1 1.94 1.51c.06.27.28.49.55.49H17a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7c0-1.1.9-2 2-2h1.07c.27 0 .49-.22.55-.49ZM12 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" clipRule="evenodd" className={colorClass} />
    <path fill={color} d="M4 10.35c-1.18.94-2 2.18-2 3.65 0 1.78 1.2 3.22 2.79 4.2 1.15.71 2.6 1.24 4.21 1.53v2.06c0 .45.54.67.85.36l2.8-2.8a.5.5 0 0 0 0-.7l-2.8-2.8a.5.5 0 0 0-.85.36v1.48a10.06 10.06 0 0 1-3.16-1.2C4.54 15.7 4 14.8 4 14v-3.65ZM20 14c0 .61-.31 1.27-1.05 1.92a8.23 8.23 0 0 1-3.22 1.6 1 1 0 0 0 .54 1.92 10.2 10.2 0 0 0 4-2.02A4.59 4.59 0 0 0 22 14c0-1.47-.82-2.7-2-3.65V14Z" className={colorClass} />
  </>
));

export const ExperimentalMicrophoneSparkleIcon = icon(({ color, colorClass }) => (
  <>
    <path fill={color} d="M5.04 12c-.37 0-.7.34-.58.7A8 8 0 0 0 11 17.93V20H9a1 1 0 1 0 0 2h6a1 1 0 1 0 0-2h-2v-2.06A8 8 0 0 0 20 10a1 1 0 1 0-2 0 6 6 0 0 1-11.56 2.27.62.62 0 0 0-.7-.35c-.23.05-.47.08-.7.08Z" className={colorClass} />
    <path fill={color} d="M8 9.94V10a4 4 0 0 0 8 0V6a4 4 0 0 0-4.53-3.97c-.4.06-.47.58-.21.9A3.22 3.22 0 0 1 9.9 8l-1.16.43a.5.5 0 0 0-.3.3L8.01 9.9 8 9.94Z" className={colorClass} />
    <path fill={color} d="m9.2 3.86-.46-.17-.91-.34a2 2 0 0 1-1.18-1.18L6.14.79a1.21 1.21 0 0 0-2.28 0l-.5 1.38a2 2 0 0 1-1.19 1.18l-1.38.51a1.21 1.21 0 0 0 0 2.28l1.38.5a2 2 0 0 1 1.18 1.19l.51 1.38a1.21 1.21 0 0 0 2.28 0l.5-1.38a2 2 0 0 1 1.19-1.18L8 6.59l1.2-.45a1.21 1.21 0 0 0 0-2.28Z" className={colorClass} />
  </>
));

export const ExperimentalMicrophoneSparkleMutedIcon = icon(({ color, colorClass }) => (
  <>
    <path fill={color} d="M10.78 17.22c-.25.25-.13.67.22.72V20H9a1 1 0 1 0 0 2h6a1 1 0 1 0 0-2h-2v-2.06A8 8 0 0 0 20 10a1 1 0 1 0-2 0 6 6 0 0 1-5.8 6 .52.52 0 0 0-.35.15l-1.07 1.07ZM15.4 4.6a.46.46 0 0 0 .1-.56 4 4 0 0 0-4.03-2c-.4.05-.47.57-.21.89A3.22 3.22 0 0 1 9.9 8l-1.16.43a.5.5 0 0 0-.3.3L8.01 9.9 8 9.94V10c0 .33.04.66.12.96.08.34.5.42.74.18L15.4 4.6ZM5.1 14.07c.17.26.53.3.75.08l.75-.75c.16-.16.19-.41.08-.62a5.99 5.99 0 0 1-.24-.51.62.62 0 0 0-.7-.35c-.23.05-.47.08-.7.08-.37 0-.7.34-.58.7.18.47.4.93.65 1.37Z" className={colorClass} />
    <path fill={color} d="M9.2 3.86a1.21 1.21 0 0 1 0 2.28l-1.37.5a2 2 0 0 0-1.18 1.19l-.51 1.38a1.21 1.21 0 0 1-2.28 0l-.5-1.38a2 2 0 0 0-1.19-1.18L.79 6.14a1.21 1.21 0 0 1 0-2.28l1.38-.5a2 2 0 0 0 1.18-1.19L3.86.79a1.21 1.21 0 0 1 2.28 0l.5 1.38a2 2 0 0 0 1.19 1.18l1.38.51Z" className={colorClass} />
    <path fill={color} fillRule="evenodd" d="M22.7 1.3a1 1 0 0 1 0 1.4l-20 20a1 1 0 0 1-1.4-1.4l20-20a1 1 0 0 1 1.4 0Z" clipRule="evenodd" className={colorClass} />
  </>
));

export const ExperimentalMicrophoneSpeakingIcon = layeredIcon({ secondaryColor: "var(--icon-voice-speaking)", secondaryColorClass: "" }, ({ color, colorClass, secondaryColor, secondaryColorClass }) => (
  <>
    <path fill={color} d="M5 9a1 1 0 0 1 1 1 6 6 0 0 0 11.37 2.68c.2-.4.58-.68 1.03-.68.68 0 1.18.65.9 1.27a8 8 0 0 1-6.3 4.67V20h2a1 1 0 1 1 0 2H9a1 1 0 0 1 0-2h2v-2.06A8 8 0 0 1 4 10a1 1 0 0 1 1-1Z" className={colorClass} />
    <path fill={color} d="M11.01 2.12c.54-.13.99.33.99.88v3.75c0 .92.72 1.68 1.63 1.74h.83c.83 0 1.5.68 1.5 1.51 0 1.11-.45 2.12-1.18 2.84-.1.12-.21.23-.34.33a3.98 3.98 0 0 1-2.37.83h-.1A4 4 0 0 1 8 10V6a4 4 0 0 1 3.01-3.88Z" className={colorClass} />
    <path fill={secondaryColor} d="M21.78 8.89a6.67 6.67 0 0 0-6.67-6.67 1.11 1.11 0 0 1 0-2.22C20.02 0 24 3.98 24 8.89a1.11 1.11 0 0 1-2.22 0Z" className={secondaryColorClass} />
    <path fill={secondaryColor} d="M17.67 8.89c0-1.23-1-2.22-2.23-2.22a1.11 1.11 0 0 1 0-2.23A4.44 4.44 0 0 1 19.9 8.9a1.11 1.11 0 0 1-2.22 0Z" className={secondaryColorClass} />
  </>
));

export const ExperimentalMobilePhoneTransferIcon = icon(({ color, colorClass }) => (
  <>
    <path fill={color} d="M16 1a3 3 0 0 1 3 3v8.5a.5.5 0 0 1-.5.5h-1a.5.5 0 0 1-.5-.5V4a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h4.5c.28 0 .5.22.5.5v5a.5.5 0 0 1-.5.5H8a3 3 0 0 1-3-3V4a3 3 0 0 1 3-3h8Z" className={colorClass} />
    <path fill={color} d="M22 15a1 1 0 1 1 0 2h-3.59l4.3 4.3a1 1 0 1 1-1.42 1.4L17 18.42V22a1 1 0 1 1-2 0v-6a1 1 0 0 1 1-1h6Z" className={colorClass} />
  </>
));

export const ExperimentalScreenTransferIcon = icon(({ color, colorClass }) => (
  <path fill={color} d="M22 15a1 1 0 1 1 0 2h-3.59l4.3 4.3a1 1 0 1 1-1.42 1.4L17 18.42V22a1 1 0 1 1-2 0v-6a1 1 0 0 1 1-1h6ZM12.5 17c.28 0 .5.22.5.5v4a.5.5 0 0 1-.5.5H9a1 1 0 1 1 0-2h1.5a.5.5 0 0 0 .5-.5v-2c0-.28.22-.5.5-.5h1ZM19 2a3 3 0 0 1 3 3v7.5a.5.5 0 0 1-.5.5H16a3 3 0 0 0-2.96 2.5c-.04.27-.26.5-.54.5H5a3 3 0 0 1-3-3V5a3 3 0 0 1 3-3h14Z" className={colorClass} />
));

export const HeadphonesDenyIcon = icon(({ color, colorClass }) => (
  <>
    <path fill={color} fillRule="evenodd" d="M21.76.83a5.02 5.02 0 0 1 .78 7.7 5 5 0 0 1-7.07 0 5.02 5.02 0 0 1 0-7.07 5 5 0 0 1 6.29-.63Zm-4.88 2.05a3 3 0 0 1 3.41-.59l-4 4a3 3 0 0 1 .59-3.41Zm4.83.83-4 4a3 3 0 0 0 4-4Z" clipRule="evenodd" className={colorClass} />
    <path fill={color} d="M12.38 1c.38.02.58.45.4.78-.15.3-.3.62-.4.95A.4.4 0 0 1 12 3a9 9 0 0 0-8.95 10h1.87a5 5 0 0 1 4.1 2.13l1.37 1.97a3.1 3.1 0 0 1-.17 3.78 2.85 2.85 0 0 1-3.55.74 11 11 0 0 1 5.71-20.61ZM22.22 11.22c.34-.18.76.02.77.4L23 12a11 11 0 0 1-5.67 9.62c-1.27.71-2.73.23-3.55-.74a3.1 3.1 0 0 1-.17-3.78l1.38-1.97a5 5 0 0 1 4.1-2.13h1.86c.03-.33.05-.66.05-1a.4.4 0 0 1 .27-.38c.33-.1.65-.25.95-.4Z" className={colorClass} />
  </>
));

export const HeadphonesIcon = icon(({ color, colorClass }) => (
  <path fill={color} d="M12 3a9 9 0 0 0-8.95 10h1.87a5 5 0 0 1 4.1 2.13l1.37 1.97a3.1 3.1 0 0 1-.17 3.78 2.85 2.85 0 0 1-3.55.74 11 11 0 1 1 10.66 0c-1.27.71-2.73.23-3.55-.74a3.1 3.1 0 0 1-.17-3.78l1.38-1.97a5 5 0 0 1 4.1-2.13h1.86A9 9 0 0 0 12 3Z" className={colorClass} />
));

export const HeadphonesSlashIcon = icon(({ color, colorClass }) => (
  <path fill={color} d="M22.7 2.7a1 1 0 0 0-1.4-1.4l-20 20a1 1 0 1 0 1.4 1.4l20-20ZM17.06 2.94a.48.48 0 0 0-.11-.77A11 11 0 0 0 2.18 16.94c.14.3.53.35.76.12l3.2-3.2c.25-.25.15-.68-.2-.76a5 5 0 0 0-1.02-.1H3.05a9 9 0 0 1 12.66-9.2c.2.09.44.05.59-.1l.76-.76ZM20.2 8.28a.52.52 0 0 1 .1-.58l.76-.76a.48.48 0 0 1 .77.11 11 11 0 0 1-4.5 14.57c-1.27.71-2.73.23-3.55-.74a3.1 3.1 0 0 1-.17-3.78l1.38-1.97a5 5 0 0 1 4.1-2.13h1.86a9.1 9.1 0 0 0-.75-4.72ZM10.1 17.9c.25-.25.65-.18.74.14a3.1 3.1 0 0 1-.62 2.84 2.85 2.85 0 0 1-3.55.74.16.16 0 0 1-.04-.25l3.48-3.48Z" className={colorClass} />
));

export const LaptopPhoneIcon = icon(({ color, colorClass }) => (
  <>
    <path fill={color} d="M3 15.5V6a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v.5a.5.5 0 0 1-.5.5H17a4 4 0 0 0-4 4v4.5a.5.5 0 0 1-.5.5h-9a.5.5 0 0 1-.5-.5ZM12.5 18H2a1 1 0 1 0 0 2h10.48c.33 0 .57-.3.54-.63A4.08 4.08 0 0 1 13 19v-.5a.5.5 0 0 0-.5-.5Z" className={colorClass} />
    <path fill={color} fillRule="evenodd" d="M15 11c0-1.1.9-2 2-2h4a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2v-8Zm2 1a1 1 0 0 1 1-1h2a1 1 0 1 1 0 2h-2a1 1 0 0 1-1-1Z" clipRule="evenodd" className={colorClass} />
  </>
));

export const MicrophoneArrowRightIcon = icon(({ color, colorClass }) => (
  <>
    <path d="m19.7.3 4 4a1 1 0 0 1 0 1.4l-4 4a1 1 0 0 1-1.4-1.4L20.58 6H15a1 1 0 1 1 0-2h5.59l-2.3-2.3A1 1 0 0 1 19.71.3Z" fill={color} className={colorClass} />
    <path d="M12.62 2.05c.41.06.46.61.17.92A3 3 0 0 0 15 8h.51c.28 0 .5.22.5.5V10a4 4 0 1 1-8 0V6a4 4 0 0 1 4.62-3.95Z" fill={color} className={colorClass} />
    <path d="M17.56 12.27a.63.63 0 0 1 .73-.35c.21.05.43.08.65.08.38 0 .72.35.6.7A8 8 0 0 1 13 17.94V20h2a1 1 0 1 1 0 2H9a1 1 0 1 1 0-2h2v-2.06A8 8 0 0 1 4 10a1 1 0 0 1 2 0 6 6 0 0 0 11.56 2.27Z" fill={color} className={colorClass} />
  </>
));

export const MicrophoneDenyIcon = icon(({ color, colorClass }) => (
  <>
    <path fill={color} fillRule="evenodd" d="M21.76.83a5.02 5.02 0 0 1 .78 7.7 5 5 0 0 1-7.07 0 5.02 5.02 0 0 1 0-7.07 5 5 0 0 1 6.29-.63Zm-4.88 2.05a3 3 0 0 1 3.41-.59l-4 4a3 3 0 0 1 .59-3.41Zm4.83.83-4 4a3 3 0 0 0 4-4Z" clipRule="evenodd" className={colorClass} />
    <path fill={color} d="M12 2c.33 0 .51.35.4.66a6.99 6.99 0 0 0 3.04 8.37c.2.12.31.37.21.6A4 4 0 0 1 8 10V6a4 4 0 0 1 4-4Z" className={colorClass} />
    <path fill={color} d="M17.55 12.29c.1-.23.33-.37.58-.34.29.03.58.05.87.05h.04c.35 0 .63.32.51.65A8 8 0 0 1 13 17.94V20h2a1 1 0 1 1 0 2H9a1 1 0 1 1 0-2h2v-2.06A8 8 0 0 1 4 10a1 1 0 0 1 2 0 6 6 0 0 0 11.55 2.29Z" className={colorClass} />
  </>
));

export const MicrophoneIcon = icon(({ color, colorClass }) => (
  <>
    <path fill={color} d="M12 2a4 4 0 0 0-4 4v4a4 4 0 0 0 8 0V6a4 4 0 0 0-4-4Z" className={colorClass} />
    <path fill={color} d="M6 10a1 1 0 0 0-2 0 8 8 0 0 0 7 7.94V20H9a1 1 0 1 0 0 2h6a1 1 0 1 0 0-2h-2v-2.06A8 8 0 0 0 20 10a1 1 0 1 0-2 0 6 6 0 0 1-12 0Z" className={colorClass} />
  </>
));

export const MicrophoneSlashIcon = icon(({ color, colorClass }) => (
  <path fill={color} d="m2.7 22.7 20-20a1 1 0 0 0-1.4-1.4l-20 20a1 1 0 1 0 1.4 1.4ZM10.8 17.32c-.21.21-.1.58.2.62V20H9a1 1 0 1 0 0 2h6a1 1 0 1 0 0-2h-2v-2.06A8 8 0 0 0 20 10a1 1 0 0 0-2 0c0 1.45-.52 2.79-1.38 3.83l-.02.02A5.99 5.99 0 0 1 12.32 16a.52.52 0 0 0-.34.15l-1.18 1.18ZM15.36 4.52c.15-.15.19-.38.08-.56A4 4 0 0 0 8 6v4c0 .3.03.58.1.86.07.34.49.43.74.18l6.52-6.52ZM5.06 13.98c.16.28.53.31.75.09l.75-.75c.16-.16.19-.4.08-.61A5.97 5.97 0 0 1 6 10a1 1 0 0 0-2 0c0 1.45.39 2.81 1.06 3.98Z" className={colorClass} />
));

export const MicrophoneWarningIcon = icon(({ color, colorClass }) => (
  <>
    <path d="M5 9a1 1 0 0 1 1 1 6 6 0 0 0 11.53 2.33c.08-.2.27-.33.48-.33h1.1c.32 0 .56.3.45.62A8 8 0 0 1 13 17.94V20h2a1 1 0 0 1 0 2H9a1 1 0 0 1 0-2h2v-2.06A8 8 0 0 1 4 10a1 1 0 0 1 1-1Z" fill={color} className={colorClass} />
    <path d="M12 2c.86 0 1.65.27 2.3.73.36.25.42.75.2 1.14l-2.1 3.66c-1.22 2.12.46 4.47 2.64 4.47.19 0 .3.2.2.35A4 4 0 0 1 8 10V6a4 4 0 0 1 4-4Z" fill={color} className={colorClass} />
    <path fillRule="evenodd" d="M18.09 1.63c.4-.7 1.43-.7 1.82 0l3.96 6.9c.38.66-.12 1.47-.91 1.47h-7.92c-.79 0-1.3-.81-.91-1.48l3.96-6.9ZM19 7a1 1 0 1 0 0 2 1 1 0 0 0 0-2Zm-.45-3.5a.5.5 0 0 0-.5.55l.22 2.02c.01.16.17.26.33.23a1.93 1.93 0 0 1 .8 0c.16.03.32-.07.33-.23l.21-2.02a.5.5 0 0 0-.5-.55h-.89Z" clipRule="evenodd" fill={color} className={colorClass} />
  </>
));

export const MobilePhoneControllerIcon = icon(({ color, colorClass }) => (
  <>
    <path fill={color} d="M5 4a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v8.5a.5.5 0 0 1-.5.5h-1a.5.5 0 0 1-.5-.5V4a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h1.18c.3 0 .54.26.5.56l-.37 2.94c-.07.6-.01 1.18.16 1.7.11.38-.14.8-.52.8H8a3 3 0 0 1-3-3V4Z" className={colorClass} />
    <path fill={color} d="M14.02 15c-1.15 0-2.13.86-2.27 2l-.46 3.7a2.05 2.05 0 0 0 4.04.65l.17-.85h3l.17.85a2.05 2.05 0 0 0 4.04-.65l-.46-3.7a2.29 2.29 0 0 0-2.27-2h-5.96Z" className={colorClass} />
  </>
));

export const MobilePhoneDenyIcon = icon(({ color, colorClass }) => (
  <>
    <path fill={color} fillRule="evenodd" d="M15.46 15.46a5 5 0 0 1 7.07 0 5 5 0 0 1-7.07 7.07 5 5 0 0 1 0-7.07Zm2.25 6.25a3 3 0 0 0 4-4l-4 4Zm2.58-5.42a3 3 0 0 0-4 4l4-4Z" clipRule="evenodd" className={colorClass} />
    <path fill={color} d="M16 1c.34 0 .38.45.11.67a3.03 3.03 0 0 0-.8 1 .56.56 0 0 1-.5.33H8a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h3.62c.34 0 .58.32.51.65a7 7 0 0 0-.11.85.53.53 0 0 1-.52.5H11a1 1 0 1 0 0 2h.92c.22 0 .41.15.49.35.1.29.22.56.35.83.19.36-.06.82-.46.82H8a3 3 0 0 1-3-3V4a3 3 0 0 1 3-3h8Z" className={colorClass} />
    <path fill={color} d="M17.3 3.3a1 1 0 0 1 1.4 0l3 3a1 1 0 0 1 0 1.4l-3 3a1 1 0 1 1-1.4-1.4L18.58 8H18a5 5 0 0 0-5 5 1 1 0 1 1-2 0 7 7 0 0 1 7-7h.59l-1.3-1.3a1 1 0 0 1 0-1.4Z" className={colorClass} />
  </>
));

export const MobilePhoneIcon = icon(({ color, colorClass }) => (
  <path fill={color} fillRule="evenodd" d="M5 4a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v16a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V4Zm5 16a1 1 0 0 1 1-1h2a1 1 0 1 1 0 2h-2a1 1 0 0 1-1-1ZM8 3a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V4a1 1 0 0 0-1-1H8Z" clipRule="evenodd" className={colorClass} />
));

export const MobilePhonePlusIcon = icon(({ color, colorClass }) => (
  <>
    <path fill={color} d="M8 1a3 3 0 0 0-3 3v16a3 3 0 0 0 3 3h7.5a.5.5 0 0 0 0-1H15a3 3 0 0 1-2.81-4.05c.15-.4-.11-.95-.54-.95H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v7.65c0 .43.55.69.95.54A3 3 0 0 1 19 12V4a3 3 0 0 0-3-3H8Z" className={colorClass} />
    <path fill={color} d="M19 14a1 1 0 0 1 1 1v3h3a1 1 0 0 1 0 2h-3v3a1 1 0 0 1-2 0v-3h-3a1 1 0 1 1 0-2h3v-3a1 1 0 0 1 1-1Z" className={colorClass} />
  </>
));

export const MobilePhoneSettingsIcon = icon(({ color, colorClass }) => (
  <>
    <path d="M8 1a3 3 0 0 0-3 3v16a3 3 0 0 0 3 3h4.3c.4 0 .65-.46.46-.82a6.97 6.97 0 0 1-.63-4.53c.06-.33-.18-.65-.51-.65H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v7.62c0 .33.32.57.65.51a7 7 0 0 1 .85-.11c.28-.02.5-.24.5-.52V4a3 3 0 0 0-3-3H8Z" fill={color} className={colorClass} />
    <path fillRule="evenodd" d="M18.06 14.57c-.02-.25.12-.5.37-.54a5.04 5.04 0 0 1 1.14 0c.25.03.4.29.37.54-.04.48.13.9.47 1.04.33.14.75-.04 1.06-.4.16-.2.44-.28.64-.13.3.24.57.51.8.81.16.2.08.48-.11.64-.37.31-.55.73-.4 1.06.13.34.55.51 1.03.47.25-.02.5.12.54.37a5.04 5.04 0 0 1 0 1.14c-.03.25-.29.39-.54.37-.48-.04-.9.13-1.04.47-.14.33.04.75.4 1.06.2.16.28.44.13.64-.24.3-.51.57-.81.8-.2.16-.48.08-.64-.11-.31-.37-.73-.55-1.06-.4-.34.13-.51.55-.47 1.03.02.25-.12.5-.37.54a5.05 5.05 0 0 1-1.14 0c-.25-.03-.39-.29-.37-.54.04-.48-.13-.9-.47-1.04-.33-.14-.75.04-1.06.4-.16.2-.44.28-.64.13-.3-.24-.57-.51-.8-.81-.16-.2-.08-.48.11-.64.37-.31.55-.73.4-1.06-.13-.34-.55-.51-1.03-.47-.25.02-.5-.12-.54-.37a5.04 5.04 0 0 1 0-1.14c.03-.25.29-.39.54-.37.48.04.9-.13 1.04-.47.14-.33-.04-.75-.4-1.06-.2-.16-.28-.44-.13-.64.24-.3.51-.57.81-.8.2-.16.48-.08.64.11.31.37.73.55 1.06.4.34-.13.51-.55.47-1.03ZM19 20.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z" clipRule="evenodd" fill={color} className={colorClass} />
  </>
));

export const MobilePhoneShareIcon = icon(({ color, colorClass }) => (
  <>
    <path fill={color} fillRule="evenodd" d="M8 1a3 3 0 0 0-3 3v16a3 3 0 0 0 3 3h8a3 3 0 0 0 3-3v-6.46c0-.35-.34-.6-.69-.56-.2.03-.41.03-.62 0-.35-.03-.69.21-.69.56V16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h6.82c.2 0 .4-.14.49-.33a3 3 0 0 1 .8-1c.27-.22.23-.67-.11-.67H8Zm3 18a1 1 0 1 0 0 2h2a1 1 0 1 0 0-2h-2Z" clipRule="evenodd" className={colorClass} />
    <path fill={color} d="M22 7a1 1 0 0 0-.3-.7l-3-3a1 1 0 1 0-1.4 1.4L18.58 6H18a7 7 0 0 0-7 7 1 1 0 1 0 2 0 5 5 0 0 1 5-5h.59l-1.3 1.3a1 1 0 0 0 1.42 1.4l3-3A1 1 0 0 0 22 7Z" className={colorClass} />
  </>
));

export const MobilePhoneSpeakerIcon = icon(({ color, colorClass }) => (
  <>
    <path fill={color} d="M8 1a3 3 0 0 0-3 3v16a3 3 0 0 0 3 3h2.5a.5.5 0 0 0 .5-.5v-5a.5.5 0 0 0-.5-.5H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v3.5c0 .28.22.5.5.5h1a.5.5 0 0 0 .5-.5V4a3 3 0 0 0-3-3H8ZM18 18a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z" className={colorClass} />
    <path fill={color} fillRule="evenodd" d="M14 10a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V11a1 1 0 0 0-1-1h-6Zm5.5 8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0ZM18 13a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z" clipRule="evenodd" className={colorClass} />
  </>
));

export const MobilePhoneVideoIcon = icon(({ color, colorClass }) => (
  <>
    <path fill={color} d="M8 1a3 3 0 0 0-3 3v16a3 3 0 0 0 3 3h3.67c.38 0 .63-.42.52-.8A4 4 0 0 1 12 21v-3.5a.5.5 0 0 0-.5-.5H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v8.5c0 .28.22.5.5.5h1a.5.5 0 0 0 .5-.5V4a3 3 0 0 0-3-3H8Z" className={colorClass} />
    <path fill={color} d="M14 17c0-1.1.9-2 2-2h3a2 2 0 0 1 2 2v.36c0-.21.14-.4.34-.47l2-.67a.5.5 0 0 1 .66.47v4.62a.5.5 0 0 1-.66.47l-2-.67a.5.5 0 0 1-.34-.47V21a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2v-4Z" className={colorClass} />
  </>
));

export const MobilePhoneXIcon = icon(({ color, colorClass }) => (
  <>
    <path fill={color} d="M8.3 6.3a1 1 0 0 1 1.4 0L12 8.58l2.3-2.3a1 1 0 1 1 1.4 1.42L13.42 10l2.3 2.3a1 1 0 0 1-1.42 1.4L12 11.42l-2.3 2.3a1 1 0 0 1-1.4-1.42L10.58 10l-2.3-2.3a1 1 0 0 1 0-1.4Z" className={colorClass} />
    <path fill={color} fillRule="evenodd" d="M8 1a3 3 0 0 0-3 3v16a3 3 0 0 0 3 3h8a3 3 0 0 0 3-3V4a3 3 0 0 0-3-3H8Zm3 18a1 1 0 1 0 0 2h2a1 1 0 1 0 0-2h-2ZM7 4a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4Z" clipRule="evenodd" className={colorClass} />
  </>
));

export const MusicAlbumIcon = icon(({ color, colorClass }) => (
  <path fill={color} fillRule="evenodd" d="M19 2a3 3 0 0 1 3 3v14a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3V5a3 3 0 0 1 3-3h14Zm-8.9 3.05a2 2 0 0 0-2.65 1.89v5.85c-.15-.03-.3-.04-.45-.04-1.36 0-2.46.94-2.46 2.1 0 1.17 1.1 2.11 2.46 2.11 1.29 0 2.35-.86 2.44-1.95V8.28l6.7 2.32v4.28c-.14-.02-.3-.03-.45-.03-1.35 0-2.45.94-2.45 2.1 0 1.17 1.1 2.1 2.45 2.11 1.35 0 2.45-.94 2.45-2.1V9.07c0-.75-.47-1.4-1.17-1.65L10.1 5.05Z" clipRule="evenodd" className={colorClass} />
));

export const MusicArtistIcon = icon(({ color, colorClass }) => (
  <path fill={color} d="M12.47 11c1.17 0 2.3.21 3.33.6.42.16.38.8.01 1.06-.9.63-1.5 1.67-1.5 2.9v1.58c0 .4-.25.76-.6.97l-.33.23A3.4 3.4 0 0 0 12 20.79l-.01.22v.22l.01.1c.04.34-.2.67-.54.67H6.15a.5.5 0 0 1-.5-.55l.27-2.6c.02-.26-.28-.37-.41-.16-.48.74-1.03 1.8-1.32 2.9a.53.53 0 0 1-.5.41h-.22C2.66 22 2 21.34 2 20.53A9.53 9.53 0 0 1 11.53 11h.94ZM12 2a4 4 0 1 1 0 8 4 4 0 0 1 0-8ZM16.31 15.55c0-1.06 1.05-1.8 2.05-1.46l4.66 1.59c.58.2.98.75.98 1.37v5.47c-.04.82-.92 1.48-2 1.48-1.11 0-2.01-.68-2.01-1.53 0-.84.9-1.52 2-1.52l.3.01v-3l-4.28-1.46v4.52c0 .84-.9 1.52-2 1.52-1.11 0-2.01-.69-2.01-1.53 0-.84.9-1.53 2-1.53l.31.02v-3.95Z" className={colorClass} />
));

export const MusicIcon = icon(({ color, colorClass }) => (
  <path fill={color} d="M8.65 1.51A2 2 0 0 0 6 3.41v9.88A3.98 3.98 0 0 0 4.5 13C2.57 13 1 14.34 1 16s1.57 3 3.5 3S8 17.66 8 16V5.4l11 3.81v7.08a3.98 3.98 0 0 0-1.5-.29c-1.93 0-3.5 1.34-3.5 3s1.57 3 3.5 3 3.5-1.34 3.5-3V7.03c0-.74-.47-1.4-1.18-1.65L8.65 1.51Z" className={colorClass} />
));

export const MusicSlashIcon = icon(({ color, colorClass }) => (
  <path fill={color} d="M22.7 2.7a1 1 0 0 0-1.4-1.4l-20 20a1 1 0 1 0 1.4 1.4l20-20ZM15.2 3.78a.5.5 0 0 1 .2.83l-2.28 2.27a.5.5 0 0 1-.52.12L8 5.4v6.4a.5.5 0 0 1-.15.35L2.3 17.7c-.2.2-.5.2-.67 0A2.7 2.7 0 0 1 1 16c0-1.66 1.57-3 3.5-3 .54 0 1.05.1 1.5.29V3.4a2 2 0 0 1 2.65-1.89l6.55 2.27ZM19.15 8.85a.5.5 0 0 0-.15.36v7.08a3.98 3.98 0 0 0-1.5-.29c-1.93 0-3.5 1.34-3.5 3s1.57 3 3.5 3 3.5-1.34 3.5-3V7.6a.25.25 0 0 0-.43-.17l-1.42 1.42Z" className={colorClass} />
));

export const PhoneCallIcon = icon(({ color, colorClass }) => (
  <>
    <path fill={color} d="M2 7.4A5.4 5.4 0 0 1 7.4 2c.36 0 .7.22.83.55l1.93 4.64a1 1 0 0 1-.43 1.25L7 10a8.52 8.52 0 0 0 7 7l1.12-2.24a1 1 0 0 1 1.19-.51l5.06 1.56c.38.11.63.46.63.85C22 19.6 19.6 22 16.66 22h-.37C8.39 22 2 15.6 2 7.71V7.4ZM13 3a1 1 0 0 1 1-1 8 8 0 0 1 8 8 1 1 0 1 1-2 0 6 6 0 0 0-6-6 1 1 0 0 1-1-1Z" className={colorClass} />
    <path fill={color} d="M13 7a1 1 0 0 1 1-1 4 4 0 0 1 4 4 1 1 0 1 1-2 0 2 2 0 0 0-2-2 1 1 0 0 1-1-1Z" className={colorClass} />
  </>
));

export const PhoneHangUpIcon = icon(({ color, colorClass }) => (
  <path fill={color} d="m21.5 16.6-.13.14a.88.88 0 0 1-.97.2l-4.09-1.7a.99.99 0 0 1-.57-1.18l.73-2.7c-2.24-3-6.7-3-8.94 0l.7 2.1a.99.99 0 0 1-.48 1.19l-4.13 2.2a.87.87 0 0 1-1.03-.15l-.1-.1a5.18 5.18 0 0 1-.32-6.92 12.67 12.67 0 0 1 19.66 0 5.18 5.18 0 0 1-.32 6.92Z" className={colorClass} />
));

export const PhoneIcon = icon(({ color, colorClass }) => (
  <path fill={color} d="M7.4 2A5.4 5.4 0 0 0 2 7.4v.31C2 15.61 8.4 22 16.29 22h.37C19.6 22 22 19.6 22 16.66c0-.4-.25-.74-.63-.85l-5.06-1.56a1 1 0 0 0-1.19.5L14 17a8.52 8.52 0 0 1-7-7l2.73-1.56a1 1 0 0 0 .43-1.25L8.23 2.55A.9.9 0 0 0 7.4 2Z" className={colorClass} />
));

export const ScreenArrowIcon = icon(({ color, colorClass }) => (
  <>
    <path fill={color} fillRule="evenodd" d="M2 5a3 3 0 0 1 3-3h14a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3V5Zm16 3a1 1 0 0 0-.3-.7l-3-3a1 1 0 1 0-1.4 1.4L14.58 7H13a6 6 0 0 0-6 6 1 1 0 1 0 2 0 4 4 0 0 1 4-4h1.59l-1.3 1.3a1 1 0 0 0 1.42 1.4l3-3A1 1 0 0 0 18 8Z" clipRule="evenodd" className={colorClass} />
    <path fill={color} d="M13 19.5c0 .28.22.5.5.5H15a1 1 0 1 1 0 2H9a1 1 0 1 1 0-2h1.5a.5.5 0 0 0 .5-.5v-2c0-.28.22-.5.5-.5h1c.28 0 .5.22.5.5v2Z" className={colorClass} />
  </>
));

export const ScreenDenyIcon = icon(({ color, colorClass }) => (
  <>
    <path fill={color} fillRule="evenodd" d="M15.46 15.46a5 5 0 0 1 7.07 0 5 5 0 0 1-7.07 7.07 5 5 0 0 1 0-7.07Zm2.25 6.25a3 3 0 0 0 4-4l-4 4Zm2.58-5.42a3 3 0 0 0-4 4l4-4Z" clipRule="evenodd" className={colorClass} />
    <path fill={color} d="M11.62 17c.34 0 .58.32.51.65a7 7 0 0 0 .25 3.62c.12.35-.13.73-.5.73H9a1 1 0 1 1 0-2h1.5a.5.5 0 0 0 .5-.5v-2c0-.28.22-.5.5-.5h.12Z" className={colorClass} />
    <path fill={color} fillRule="evenodd" d="M19 2a3 3 0 0 1 3 3v6.88c0 .37-.38.61-.73.5a6.99 6.99 0 0 0-8.3 3.06c-.2.33-.54.56-.93.56H5a3 3 0 0 1-3-3V5a3 3 0 0 1 3-3h14Zm-4.3 2.3a1 1 0 1 0-1.4 1.4L14.58 7H13a6 6 0 0 0-6 6 1 1 0 1 0 2 0 4 4 0 0 1 4-4h1.59l-1.3 1.3a1 1 0 1 0 1.42 1.4l3-3a1 1 0 0 0 0-1.4l-3-3Z" clipRule="evenodd" className={colorClass} />
  </>
));

export const ScreenIcon = icon(({ color, colorClass }) => (
  <path fill={color} d="M5 2a3 3 0 0 0-3 3v8a3 3 0 0 0 3 3h14a3 3 0 0 0 3-3V5a3 3 0 0 0-3-3H5ZM13.5 20a.5.5 0 0 1-.5-.5v-2a.5.5 0 0 0-.5-.5h-1a.5.5 0 0 0-.5.5v2a.5.5 0 0 1-.5.5H9a1 1 0 1 0 0 2h6a1 1 0 1 0 0-2h-1.5Z" className={colorClass} />
));

export const ScreenSlashIcon = icon(({ color, colorClass }) => (
  <path fill={color} d="m2.7 22.7 20-20a1 1 0 0 0-1.4-1.4l-20 20a1 1 0 1 0 1.4 1.4ZM13.2 16a.5.5 0 0 1-.35-.85l8.3-8.3a.5.5 0 0 1 .85.36V13a3 3 0 0 1-3 3h-5.8ZM17.15 2.85a.5.5 0 0 0-.36-.85H5a3 3 0 0 0-3 3v8a3 3 0 0 0 1.85 2.77c.17.07.36.02.49-.11l12.8-12.8ZM13.5 20a.5.5 0 0 1-.5-.5v-2a.5.5 0 0 0-.5-.5h-1a.5.5 0 0 0-.5.5v2a.5.5 0 0 1-.5.5H9a1 1 0 1 0 0 2h6a1 1 0 1 0 0-2h-1.5Z" className={colorClass} />
));

export const ScreenStreamIcon = icon(({ color, colorClass }) => (
  <>
    <path fill={color} fillRule="evenodd" d="M2 5a3 3 0 0 1 3-3h14a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3V5Zm5 2c0-1.1.9-2 2-2h3a2 2 0 0 1 2 2v.36c0-.21.14-.4.34-.47l2-.67a.5.5 0 0 1 .66.47v4.62a.5.5 0 0 1-.66.47l-2-.67a.5.5 0 0 1-.34-.47V11a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V7Z" clipRule="evenodd" className={colorClass} />
    <path fill={color} d="M13 19.5c0 .28.22.5.5.5H15a1 1 0 1 1 0 2H9a1 1 0 1 1 0-2h1.5a.5.5 0 0 0 .5-.5v-2c0-.28.22-.5.5-.5h1c.28 0 .5.22.5.5v2Z" className={colorClass} />
  </>
));

export const ScreenSystemRequirementsIcon = icon(({ color, colorClass }) => (
  <>
    <path fill={color} d="M9 9V7h2v2H9ZM13 9v2h-2V9h2ZM9 9v2H7V9h2ZM13 9h2v2h2V9h-2V7h-2v2Z" className={colorClass} />
    <path fill={color} fillRule="evenodd" d="M2 5a3 3 0 0 1 3-3h14a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3V5Zm3 0h2v2H5V5Zm4 2H7v2H5v2h2v2h2v-2h2v2h2v-2h2v2h2v-2h2V9h-2V7h2V5h-2v2h-2V5h-2v2h-2V5H9v2Z" clipRule="evenodd" className={colorClass} />
    <path fill={color} d="M13 19.5c0 .28.22.5.5.5H15a1 1 0 1 1 0 2H9a1 1 0 1 1 0-2h1.5a.5.5 0 0 0 .5-.5v-2c0-.28.22-.5.5-.5h1c.28 0 .5.22.5.5v2Z" className={colorClass} />
  </>
));

export const ScreenXIcon = icon(({ color, colorClass }) => (
  <>
    <path fill={color} fillRule="evenodd" d="M2 5a3 3 0 0 1 3-3h14a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3V5Zm6.3.3a1 1 0 0 1 1.4 0L12 7.58l2.3-2.3a1 1 0 1 1 1.4 1.42L13.42 9l2.3 2.3a1 1 0 0 1-1.42 1.4L12 10.42l-2.3 2.3a1 1 0 0 1-1.4-1.42L10.58 9l-2.3-2.3a1 1 0 0 1 0-1.4Z" clipRule="evenodd" className={colorClass} />
    <path fill={color} d="M13 19.5c0 .28.22.5.5.5H15a1 1 0 1 1 0 2H9a1 1 0 1 1 0-2h1.5a.5.5 0 0 0 .5-.5v-2c0-.28.22-.5.5-.5h1c.28 0 .5.22.5.5v2Z" className={colorClass} />
  </>
));

export const SoundboardDenyIcon = icon(({ color, colorClass }) => (
  <>
    <path d="M3.86 8.86c1.78-1.78 5.75-.7 8.86 2.41a13.5 13.5 0 0 1 1.62 1.94c.14.21.09.5-.1.66-.2.2-.4.4-.57.6a.59.59 0 0 1-.93-.04c-.38-.58-.86-1.17-1.43-1.74a9.62 9.62 0 0 0-4.05-2.53c-1.27-.35-1.83-.05-1.99.11-.16.16-.46.72-.11 2a9.61 9.61 0 0 0 2.53 4.04 9.61 9.61 0 0 0 4.22 2.57c.06.02.1.07.1.12 0 .52.05 1.03.16 1.51.06.3-.13.61-.44.65l-7.65 1a2 2 0 0 1-2.24-2.24L3 11c.04-.86.32-1.6.86-2.14ZM21.76 9.03a1 1 0 0 1 .48 1.94l-4 1a1 1 0 1 1-.48-1.94l4-1ZM19.3 3.3a1 1 0 1 1 1.4 1.4l-4 4a1 1 0 0 1-1.4-1.4l4-4ZM7.68 2.05a1 1 0 0 1 1.27.63l1 3a1 1 0 0 1-1.9.64l-1-3a1 1 0 0 1 .63-1.27ZM13.03 1.76a1 1 0 0 1 1.94.48l-1 4a1 1 0 0 1-1.94-.48l1-4Z" fill={color} className={colorClass} />
    <path fillRule="evenodd" d="M21.76 14.83a5.03 5.03 0 0 1 1.41 1.41 5 5 0 0 1-7.7 6.3 5.02 5.02 0 0 1 0-7.07 5 5 0 0 1 6.3-.64Zm-4.88 2.05a3 3 0 0 1 3.42-.58l-4 4a3 3 0 0 1 .58-3.42Zm4.83.83-4 4a3 3 0 0 0 4-4Z" clipRule="evenodd" fill={color} className={colorClass} />
  </>
));

export const SoundboardIcon = icon(({ color, colorClass }) => (
  <>
    <path fill={color} d="M14.24 1.03a1 1 0 0 1 .73 1.21l-1 4a1 1 0 1 1-1.94-.48l1-4a1 1 0 0 1 1.21-.73ZM20.7 4.7a1 1 0 0 0-1.4-1.4l-4 4a1 1 0 0 0 1.4 1.4l4-4Z" className={colorClass} />
    <path fill={color} fillRule="evenodd" d="M15.14 20.14c1.78-1.78.7-5.75-2.42-8.86-3.11-3.12-7.08-4.2-8.86-2.42A3.13 3.13 0 0 0 3 11V11l-1.16 8.92a2 2 0 0 0 2.24 2.24L13 21c.86-.04 1.6-.32 2.14-.86Zm-1.3-3.4a9.61 9.61 0 0 0-2.53-4.05 9.61 9.61 0 0 0-4.05-2.53c-1.27-.35-1.82-.05-1.99.11-.16.17-.46.72-.11 2a9.61 9.61 0 0 0 2.53 4.04 9.61 9.61 0 0 0 4.05 2.53c1.27.35 1.82.05 1.99-.11.16-.17.46-.72.11-2Z" clipRule="evenodd" className={colorClass} />
    <path fill={color} d="M7.05 3.32a1 1 0 0 1 1.9-.64l1 3a1 1 0 0 1-1.9.64l-1-3ZM22.97 9.76a1 1 0 0 0-1.21-.73l-4 1a1 1 0 1 0 .48 1.94l4-1a1 1 0 0 0 .73-1.21ZM20.68 16.95a1 1 0 0 0 .64-1.9l-3-1a1 1 0 0 0-.64 1.9l3 1Z" className={colorClass} />
  </>
));

export const SoundboardNewIcon = layeredIcon({ secondaryColor: "var(--icon-brand)", secondaryColorClass: "" }, ({ color, colorClass, secondaryColor, secondaryColorClass }) => (
  <>
    <path fill={color} d="M3.86 8.86c1.78-1.78 5.75-.7 8.86 2.41a13.5 13.5 0 0 1 1.62 1.94c.14.21.09.5-.1.66-.2.2-.4.4-.57.6a.59.59 0 0 1-.93-.04c-.38-.58-.86-1.17-1.43-1.74a9.62 9.62 0 0 0-4.05-2.53c-1.27-.35-1.83-.05-1.99.11-.16.16-.46.72-.11 2a9.61 9.61 0 0 0 2.53 4.04 9.61 9.61 0 0 0 4.22 2.57c.06.02.1.07.1.12 0 .52.05 1.03.16 1.51.06.3-.13.61-.44.65l-7.65 1a2 2 0 0 1-2.24-2.24L3 11c.04-.86.32-1.6.86-2.14ZM21.76 9.03a1 1 0 0 1 .48 1.94l-4 1a1 1 0 1 1-.48-1.94l4-1ZM19.3 3.3a1 1 0 1 1 1.4 1.4l-4 4a1 1 0 0 1-1.4-1.4l4-4ZM7.68 2.05a1 1 0 0 1 1.27.63l1 3a1 1 0 0 1-1.9.64l-1-3a1 1 0 0 1 .63-1.27ZM13.03 1.76a1 1 0 0 1 1.94.48l-1 4a1 1 0 0 1-1.94-.48l1-4Z" className={colorClass} />
    <circle cx="19" cy="19" r="5" fill={secondaryColor} className={secondaryColorClass} />
  </>
));

export const SoundboardSlashIcon = icon(({ color, colorClass }) => (
  <path fill={color} d="M17.15 10.85c-.1.1-.16.23-.13.36a1 1 0 0 0 1.22.76l4-1a1 1 0 1 0-.48-1.94l-3.58.9a.5.5 0 0 0-.24.13l-.8.8ZM13.94 6.06a.5.5 0 0 0 .13-.24l.9-3.58a1 1 0 1 0-1.94-.48l-1 4a1 1 0 0 0 .76 1.22c.13.03.26-.03.36-.13l.8-.8ZM10.08 9.92a.48.48 0 0 0-.1-.76c-2.41-1.38-4.84-1.59-6.12-.3A3.13 3.13 0 0 0 3 11l-.71 5.44a.5.5 0 0 0 .85.42l2.53-2.53c.16-.16.19-.4.08-.6-.27-.52-.47-1.01-.59-1.47-.35-1.27-.05-1.82.11-1.99.17-.16.72-.46 2-.11.45.12.94.32 1.46.6.2.1.44.07.6-.1l.75-.74ZM7.56 21.71a.5.5 0 0 1-.42-.85l2.53-2.53c.16-.16.4-.19.6-.08.52.27 1.01.47 1.47.59 1.27.35 1.82.05 1.99-.11.16-.17.46-.72.11-2a7.26 7.26 0 0 0-.6-1.46.52.52 0 0 1 .1-.6l.74-.75c.22-.22.6-.18.76.1 1.38 2.41 1.59 4.84.3 6.12-.54.54-1.28.82-2.14.86l-5.44.71ZM7.05 3.32a1 1 0 0 1 1.9-.64l1 3a1 1 0 0 1-1.9.64l-1-3ZM20.68 16.95a1 1 0 0 0 .64-1.9l-3-1a1 1 0 0 0-.64 1.9l3 1ZM22.7 2.7a1 1 0 0 0-1.4-1.4l-20 20a1 1 0 1 0 1.4 1.4l20-20Z" className={colorClass} />
));

export const VideoDenyIcon = icon(({ color, colorClass }) => (
  <>
    <path fill={color} fillRule="evenodd" d="M15.46 15.46a5 5 0 0 1 7.07 0 5 5 0 0 1-7.07 7.07 5 5 0 0 1 0-7.07Zm2.25 6.25a3 3 0 0 0 4-4l-4 4Zm2.58-5.42a3 3 0 0 0-4 4l4-4Z" clipRule="evenodd" className={colorClass} />
    <path fill={color} d="M15 4a3 3 0 0 1 3 3v2.12a1 1 0 0 1 .55-.9l3-1.5a1 1 0 0 1 1.45.9v4.68c0 .4-.46.65-.82.46a7 7 0 0 0-10.16 6.66c.01.31-.22.58-.52.58H4a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3h11Z" className={colorClass} />
  </>
));

export const VideoIcon = icon(({ color, colorClass }) => (
  <path fill={color} d="M4 4a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h11a3 3 0 0 0 3-3v-2.12a1 1 0 0 0 .55.9l3 1.5a1 1 0 0 0 1.45-.9V7.62a1 1 0 0 0-1.45-.9l-3 1.5a1 1 0 0 0-.55.9V7a3 3 0 0 0-3-3H4Z" className={colorClass} />
));

export const VideoLockIcon = icon(({ color, colorClass }) => (
  <>
    <path fill={color} d="M4 4a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h8.5a.5.5 0 0 0 .5-.5V19a3 3 0 0 1 1.46-2.58.6.6 0 0 0 .26-.32 4.5 4.5 0 0 1 6.96-2.22c.42.32 1.32.02 1.32-.5V7.62a1 1 0 0 0-1.45-.9l-3 1.5a1 1 0 0 0-.55.9V7a3 3 0 0 0-3-3H4Z" className={colorClass} />
    <path fill={color} fillRule="evenodd" d="M16 18h.5v-.5a2.5 2.5 0 0 1 5 0v.5h.5a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-6a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1Zm4-.5v.5h-2v-.5a1 1 0 1 1 2 0Z" clipRule="evenodd" className={colorClass} />
  </>
));

export const VideoSelfieIcon = icon(({ color, colorClass }) => (
  <path fill={color} d="M12.23 12.63c2.48 0 5.35 1.13 6 4.32.12.56-.35 1.05-.92 1.05H6.84c-.6 0-1.07-.53-.92-1.1.83-3.15 3.45-4.27 5.92-4.27h.39ZM12.04 4.99c1.8 0 3.25 1.42 3.25 3.18a3.22 3.22 0 0 1-3.25 3.19 3.22 3.22 0 0 1-3.25-3.19A3.22 3.22 0 0 1 12.04 5ZM1 20v-2a1 1 0 1 1 2 0v2a1 1 0 0 0 1 1h2a1 1 0 0 1 0 2H4a3 3 0 0 1-3-3ZM23 4v2a1 1 0 1 1-2 0V4a1 1 0 0 0-1-1h-2a1 1 0 0 1 0-2h2a3 3 0 0 1 3 3ZM4 1h2a1 1 0 0 1 0 2H4a1 1 0 0 0-1 1v2a1 1 0 1 1-2 0V4a3 3 0 0 1 3-3ZM20 23h-2a1 1 0 0 1 0-2h2a1 1 0 0 0 1-1v-2a1 1 0 0 1 2 0v2a3 3 0 0 1-3 3Z" className={colorClass} />
));

export const VideoSlashIcon = icon(({ color, colorClass }) => (
  <path fill={color} d="M22.7 2.7a1 1 0 0 0-1.4-1.4l-20 20a1 1 0 1 0 1.4 1.4l20-20ZM9.2 20a.5.5 0 0 1-.35-.85l12.1-12.1a.5.5 0 0 1 .12-.09l.48-.24a1 1 0 0 1 1.45.9v8.76a1 1 0 0 1-1.45.9l-3-1.5a1 1 0 0 1-.55-.9V17a3 3 0 0 1-3 3H9.2ZM15.28 4.72c.27-.27.15-.71-.23-.72H4a3 3 0 0 0-3 3v10a3 3 0 0 0 .17.99c.1.3.49.35.72.12l13.4-13.4Z" className={colorClass} />
));

export const VrHeadsetIcon = icon(({ color, colorClass }) => (
  <>
    <path fill={color} d="M8.46 8.64a1 1 0 0 1 1 1c0 .44-.3.8-.72.92l-.11.07c-.08.06-.2.19-.2.41a.99.99 0 0 1-.98.86h-.06a1 1 0 0 1-.94-1.05l.02-.32c.05-1.06.92-1.9 1.99-1.9Z" className={colorClass} />
    <path fill={color} fillRule="evenodd" d="M15.55 5a5.5 5.5 0 0 1 5.15 3.67h.3a2 2 0 0 1 2 2v3.18a2 2 0 0 1-2 1.99h-.2A4.54 4.54 0 0 1 16.55 19a4.45 4.45 0 0 1-3.6-1.83 1.2 1.2 0 0 0-1.9 0 4.44 4.44 0 0 1-3.9 1.82 4.54 4.54 0 0 1-3.94-3.15H3a2 2 0 0 1-2-2v-3.18c0-1.1.9-1.99 2-1.99h.3A5.5 5.5 0 0 1 8.46 5h7.09Zm-7.1 2C6.6 7 5.06 8.5 4.97 10.41l-.02.66v3.18c0 1.43 1.05 2.66 2.34 2.74.85.06 1.63-.32 2.14-1.01a3.2 3.2 0 0 1 2.57-1.3c1 0 1.97.48 2.57 1.3.5.69 1.3 1.08 2.14 1.01 1.3-.08 2.34-1.31 2.34-2.74l-.02-3.84a3.54 3.54 0 0 0-3.49-3.43H8.45Z" clipRule="evenodd" className={colorClass} />
  </>
));
