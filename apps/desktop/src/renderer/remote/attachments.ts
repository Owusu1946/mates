import { apiFetch, type GetToken } from "../lib/api.ts";

/** The API's limit, checked here so a too-large image fails before it uploads. */
export const MAX_ATTACHMENT_BYTES = 4 * 1024 * 1024;

export type Uploaded = { id: string; name: string; contentType: string; size: number };

/**
 * An image for a mate to look at (a pasted picture, your screen), uploaded the phone's way
 * (POST /v1/attachments) and then sent with a message as `attachments: [{ id }]`. Only you can
 * open it afterwards.
 */
export async function uploadImage(getToken: GetToken, image: Blob, name: string): Promise<Uploaded> {
  if (image.size > MAX_ATTACHMENT_BYTES) throw new Error("Images must be 4 MB or smaller.");
  const form = new FormData();
  form.append("file", image, name);
  const response = await apiFetch(getToken, "/v1/attachments", { method: "POST", body: form });
  const body = (await response.json().catch(() => null)) as { attachment?: Uploaded; error?: { message?: string } } | null;
  if (!response.ok || !body?.attachment) throw new Error(body?.error?.message ?? "Couldn’t attach that image. Try again.");
  return body.attachment;
}
