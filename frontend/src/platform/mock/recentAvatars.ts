import { animatedImage } from "@/utils/imageType";
import { createNonce } from "@/utils/snowflake";
import { hash } from "./util";

export interface MockAvatar {
  id: string;
  storage_hash: string;
  description: string | null;
  data: string;
}

export function imageHash(data: string): string {
  return (animatedImage(data) ? "a_" : "") + hash(data);
}

export function rememberAvatar(history: MockAvatar[], data: string, storage_hash: string, description?: string | null) {
  const index = history.findIndex((entry) => entry.storage_hash === storage_hash);
  const entry = index < 0 ? { id: createNonce(), storage_hash, data, description: null } : history.splice(index, 1)[0];
  if (description !== undefined) entry.description = description;
  history.unshift(entry);
  if (history.length > 6) history.pop();
}

export const bouncingBallGif = "data:image/gif;base64,R0lGODlhQABAAHAfMSH/C05FVFNDQVBFMi4wAwEAAAAh+QQEMgAfACwAAAAAQABAAIAgNF5S6NIIuQABCBxIsKDBgwgTKlzIsKHDhxAjSpxIsaLFixgzatzIsaPHjyBDihxJsiTIAChNTkTJsmVKlQtdymwJ8+DMmzRrCsTJ8yXMnkB/Ag1acqjRokaJikx6dClTpR+fNo0qFWrHqlY5Yu15citXj16/Xg2LsytZlyHPykyrNifVtj7fqh0JNwDJtkjPmtSrMqzOrTp3Sg1MMClhmzwPM2SpuLHjx5AjS55MubLly5gza97MubPnz6BDhw4IACH5BAQyAB8ALBAACwAhACsAgCA0XlLo0gh/AAEIHEiwoMGDCBMqXMiwocOHECNKnEixosWLGDNSDMBRI8ePIDtODEkSJMSSKE0yTMlSZMKWMF/CjGlwps2aNmkOzHlzJ0+dP3sGnSlwKE2jLQEgXcq0aUqlTkMWjaqSalWrLrES1Lo1Kk6nB8EiZLoQacOhJ3tKTJrx48OAAAA7";

export function recentAvatarFixture(): MockAvatar[] {
  const sunset = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAGAAAABgCAMAAADVRocKAAAADFBMVEX/lXr/5amQVqtON3yZeDCCAAAA/klEQVR42u3W2Q6DMAxEUTz+/39uJQqFkMVx7Ieqc5/RHCksYtsYY4yxP0/2ctezDClLng8mRHIFkVxBJFnIBkSShWxAJFn4eUAkWYgHkAwASAWAQggGgFKIBYCHEAoA84Jz/yLEAUBVCAMAj7CwfwoxAOAS1vYPIQAAfMLy/kBo7ama97vC1gb0agAGYerfVD+Z9hvvQ/fI9Zthv/JdGt1TvTUl2NKyUOF9LFopSNjPXestC+eN1WYLwvXJ0V4u4T7RB9qG+ZkZAi3DtG4E6oZl3Q7UDMP6FPA0xuuzQGkM1x3A3TBc7QAOw3apD5iIAAECBAgQIECAAAECUb0A60gz96yHzbEAAAAASUVORK5CYII=";
  const history: MockAvatar[] = [];
  rememberAvatar(history, bouncingBallGif, imageHash(bouncingBallGif), "Bouncing turquoise ball");
  rememberAvatar(history, sunset, imageHash(sunset), "Sunset over purple hills");
  return history;
}
