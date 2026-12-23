import { searchChannels } from "./widgetChannelSearch";

self.onmessage = ({ data }: MessageEvent<{ query: string; fields: string[][] }>) => {
  self.postMessage(searchChannels(data.query, data.fields, "regex"));
};
