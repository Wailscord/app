/// <reference types="vite/client" />

interface Window {
  wailscordBack?: () => boolean;
  wails?: { theme?: (color: string, light: boolean) => void };
}
