import type { StoreAsset } from "@/views/roleSubscriptions/data";
import { createNonce } from "@/utils/snowflake";

const images = new Map<string, string>();
export function saveStoreAsset(applicationId: string, data: string): StoreAsset {
  const id = createNonce();
  images.set(`${applicationId}/${id}`, data);
  return { id, application_id: applicationId, mime_type: data.slice(5, data.indexOf(";")) };
}

export function storedImage(applicationId: string, id: string) {
  return images.get(`${applicationId}/${id}`);
}
