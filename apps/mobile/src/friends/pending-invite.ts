import { useAuth } from "@clerk/expo";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Linking from "expo-linking";
import { useEffect } from "react";

const KEY = "cooper:pending-invite";

export function inviteCodeIn(url: string | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    const path = `${parsed.host}${parsed.pathname}`.replace(/\/+$/, "");
    if (!path.endsWith("connect")) return null;
    const code = parsed.searchParams.get("c");
    return code && /^[a-z0-9]{6,20}$/.test(code) ? code : null;
  } catch {
    return null;
  }
}

export function InviteCapture() {
  const url = Linking.useURL();
  const { isLoaded, isSignedIn } = useAuth();
  useEffect(() => {
    const code = inviteCodeIn(url);
    if (code && isLoaded && !isSignedIn) void AsyncStorage.setItem(KEY, code).catch(() => undefined);
  }, [url, isLoaded, isSignedIn]);
  return null;
}

export async function takePendingInvite(): Promise<string | null> {
  try {
    const code = await AsyncStorage.getItem(KEY);
    if (code) await AsyncStorage.removeItem(KEY);
    return code;
  } catch {
    return null;
  }
}
