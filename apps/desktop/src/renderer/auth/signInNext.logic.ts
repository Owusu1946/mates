export type SignInNext = "complete" | "deviceCode" | "newPassword" | "unsupported" | "unknown";

export function signInNext(status: string | null, secondFactors: readonly { strategy: string }[] | null | undefined): SignInNext {
  if (status === "complete") return "complete";
  if (status === "needs_client_trust" || status === "needs_second_factor")
    return secondFactors?.some((factor) => factor.strategy === "email_code") ? "deviceCode" : "unsupported";
  if (status === "needs_new_password") return "newPassword";
  return "unknown";
}
