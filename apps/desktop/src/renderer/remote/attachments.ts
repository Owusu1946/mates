import { apiFetch, type GetToken } from "../lib/api.ts";

/** The API's limit, checked here so a too-large image fails before it uploads. */
export const MAX_ATTACHMENT_BYTES = 4 * 1024 * 1024;

export type Uploaded = { id: string; name: string; contentType: string; size: number };

/**
 * A file for a mate to read (a pasted picture, PDF or text file), uploaded the phone's way
 * (POST /v1/attachments) and then sent with a message as `attachments: [{ id }]`. Only you can
 * open it afterwards.
 */
export async function uploadAttachment(getToken: GetToken, file: Blob, name: string): Promise<Uploaded> {
  if (file.size > MAX_ATTACHMENT_BYTES) throw new Error("Files must be 4 MB or smaller.");
  const form = new FormData();
  form.append("file", file, name);
  const response = await apiFetch(getToken, "/v1/attachments", { method: "POST", body: form });
  const body = (await response.json().catch(() => null)) as { attachment?: Uploaded; error?: { message?: string } } | null;
  if (!response.ok || !body?.attachment) throw new Error(body?.error?.message ?? "Couldn’t attach that file. Try again.");
  return body.attachment;
}
