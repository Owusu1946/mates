const API = "https://openrouter.ai/api/v1/keys";

export type RunKey = { key: string; hash: string | null };

/**
 * Before launch only: `CODE_RUN_KEYS_UNCAPPED=true` makes run keys without a spending cap.
 * OpenRouter checks a capped key against the account's prepaid credit even when our own Bedrock
 * key (BYOK) pays, so with no credit every capped key "can only afford 0". Remove it at launch.
 */
export const runKeysUncapped = () => process.env.CODE_RUN_KEYS_UNCAPPED === "true";


export async function createRunKey(runId: string, limitUsd = Number(process.env.CODE_RUN_LIMIT_USD ?? 3), uncapped = runKeysUncapped()): Promise<RunKey> {
  const provisioning = process.env.OPENROUTER_PROVISIONING_KEY;
  if (!provisioning) throw new Error("Coding runs need OPENROUTER_PROVISIONING_KEY so the sandbox never holds the main key.");
  const response = await fetch(API, {
    method: "POST",
    headers: { authorization: `Bearer ${provisioning}`, "content-type": "application/json" },
    body: JSON.stringify(uncapped ? { name: `mates-run-${runId}` } : { name: `mates-run-${runId}`, limit: limitUsd }),
  });
  if (!response.ok) throw new Error(`OpenRouter refused a run key (${response.status}).`);
  const body = (await response.json()) as { key?: string; data?: { hash?: string } };
  if (!body.key) throw new Error("OpenRouter returned no run key.");
  return { key: body.key, hash: body.data?.hash ?? null };
}

export async function runKeyUsage(runKey: RunKey | null) {
  if (!runKey?.hash || !process.env.OPENROUTER_PROVISIONING_KEY) return null;
  try {
    const response = await fetch(`${API}/${runKey.hash}`, { headers: { authorization: `Bearer ${process.env.OPENROUTER_PROVISIONING_KEY}` }, signal: AbortSignal.timeout(10_000) });
    const body = (await response.json()) as { data?: { usage?: number } };
    return typeof body.data?.usage === "number" ? body.data.usage : null;
  } catch {
    return null;
  }
}

export async function deleteRunKey(runKey: RunKey | null) {
  if (!runKey?.hash || !process.env.OPENROUTER_PROVISIONING_KEY) return;
  await fetch(`${API}/${runKey.hash}`, { method: "DELETE", headers: { authorization: `Bearer ${process.env.OPENROUTER_PROVISIONING_KEY}` } }).catch(() => undefined);
}
