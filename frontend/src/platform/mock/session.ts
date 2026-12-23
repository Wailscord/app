import { hash } from "./util";


export const SESSION_ID = hash("session").slice(0, 32);
