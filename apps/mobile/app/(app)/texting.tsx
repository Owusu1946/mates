import { useAuth } from "@clerk/expo";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, Linking, Platform, Pressable, ScrollView, Text, View } from "react-native";
import { useToast } from "../../src/components/toast";
import { createApiClient } from "../../src/data/api";
import { haptic } from "../../src/haptics";
import { font, Group, SmallButton } from "../../src/memory/memory-ui";
import { useTheme } from "../../src/theme/provider";

type Link = { handle: string; linkedAt: string; optedOut: boolean };
type Code = { code: string; number: string; smsUrl: string; expiresInSeconds: number };

/** "+16282822212" as people write it. */
function prettyNumber(handle: string) {
  const us = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(handle);
  return us ? `+1 (${us[1]}) ${us[2]}-${us[3]}` : handle;
}

/** Android's Messages reads the text after `?body=`, iPhone's after `&body=`. */
const forThisPhone = (smsUrl: string) => (Platform.OS === "android" ? smsUrl.replace("&body=", "?body=") : smsUrl);

/**
 * Text your mates from Messages (the API's texting/, through Linq): link this phone by texting the
 * Mates number a code, then your lead mate answers like a friend would. Linked numbers can be
 * unlinked here; texting STOP stops everything.
 */
export default function TextingScreen() {
  const { getToken, userId } = useAuth();
  const token = useRef(getToken);
  token.current = getToken;
  const api = useMemo(() => createApiClient(() => token.current()), []);
  const { colors } = useTheme();
  const router = useRouter();
  const toast = useToast();
  const [code, setCode] = useState<Code | null>(null);
  const [asking, setAsking] = useState(false);

  const texting = useQuery({
    queryKey: ["texting", userId],
    enabled: !!userId,
    queryFn: async () => {
      const response = await api.v1.texting.$get();
      if (!response.ok) throw new Error("Couldn’t load texting.");
      return (await response.json()) as { available: boolean; links: Link[] };
    },
    // While a code is showing, look for the new link every few seconds.
    refetchInterval: code ? 3_000 : false,
  });
  const links = texting.data?.links ?? [];

  // The text arrived: the phone is linked.
  const before = useRef(links.length);
  useEffect(() => {
    if (code && links.length > before.current) {
      haptic.success();
      setCode(null);
      toast.show({ message: "Linked. Your mates will text you back here.", tone: "success" });
    }
    if (!code) before.current = links.length;
  }, [code, links.length, toast]);

  // A code lasts ten minutes; after that, ask for a fresh one.
  useEffect(() => {
    if (!code) return;
    const timer = setTimeout(() => setCode(null), code.expiresInSeconds * 1000);
    return () => clearTimeout(timer);
  }, [code]);

  const getCode = async () => {
    setAsking(true);
    haptic.light();
    try {
      const response = await api.v1.texting.code.$post();
      const body = (await response.json()) as Code | { error?: { message?: string } };
      if (!response.ok || !("code" in body)) throw new Error(("error" in body && body.error?.message) || "Couldn’t get a code. Try again.");
      before.current = links.length;
      setCode(body);
    } catch (error) {
      toast.show({ message: error instanceof Error ? error.message : "Couldn’t get a code. Try again.", tone: "error" });
    } finally {
      setAsking(false);
    }
  };

  const openMessages = (target: Code) => {
    haptic.light();
    void Linking.openURL(forThisPhone(target.smsUrl)).catch(() => toast.show({ message: `Text LINK ${target.code} to ${prettyNumber(target.number)}.`, tone: "info" }));
  };

  const unlink = (link: Link) =>
    Alert.alert(`Unlink ${prettyNumber(link.handle)}?`, "Your mates won’t answer texts from this number until you link it again.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Unlink",
        style: "destructive",
        onPress: async () => {
          const response = await api.v1.texting.links[":handle"].$delete({ param: { handle: encodeURIComponent(link.handle) } }).catch(() => null);
          if (!response?.ok) return toast.show({ message: "Couldn’t unlink. Try again.", tone: "error" });
          haptic.light();
          await texting.refetch();
        },
      },
    ]);

  const text = { color: colors.text, fontFamily: font.regular, fontSize: 16 } as const;
  const muted = { color: colors.textSecondary, fontFamily: font.regular, fontSize: 15, lineHeight: 22 } as const;

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.background }} contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 56, gap: 22 }}>
      <Text style={muted}>
        Text your mates from Messages, like you’d text a friend. Your lead mate answers; start with a name (“Ama, …”) to bring in another. It’s the same conversation as in the app.
      </Text>

      {texting.isPending ? (
        <ActivityIndicator color={colors.textSecondary} />
      ) : !texting.data?.available ? (
        <Group>
          <View style={{ padding: 16, gap: 10 }}>
            <Text style={{ ...text, fontFamily: font.semibold }}>Comes with Pro and Max</Text>
            <Text style={muted}>Upgrade to text your mates from Messages.</Text>
            <View style={{ flexDirection: "row" }}>
              <SmallButton label="See plans" strong onPress={() => router.navigate("/paywall")} />
            </View>
          </View>
        </Group>
      ) : (
        <>
          {code ? (
            <Group>
              <View style={{ padding: 18, gap: 14, alignItems: "center" }}>
                <Text style={{ ...muted, textAlign: "center" }}>From this phone, text</Text>
                <Text selectable accessibilityLabel={`LINK ${code.code.split("").join(" ")}`} style={{ color: colors.text, fontFamily: font.semibold, fontSize: 30, letterSpacing: 2 }}>LINK {code.code}</Text>
                <Text style={{ ...muted, textAlign: "center" }}>to {prettyNumber(code.number)}</Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => openMessages(code)}
                  style={({ pressed }) => ({ alignSelf: "stretch", height: 50, borderRadius: 14, borderCurve: "continuous", alignItems: "center", justifyContent: "center", backgroundColor: "#34C759", opacity: pressed ? 0.85 : 1 })}
                >
                  <Text style={{ color: "#fff", fontFamily: font.semibold, fontSize: 17 }}>Open Messages</Text>
                </Pressable>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <ActivityIndicator size="small" color={colors.textMuted} />
                  <Text style={{ color: colors.textMuted, fontFamily: font.regular, fontSize: 13 }}>Waiting for your text…</Text>
                </View>
              </View>
            </Group>
          ) : (
            <Group>
              <Pressable accessibilityRole="button" disabled={asking} onPress={() => void getCode()} style={({ pressed }) => ({ padding: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between", opacity: pressed || asking ? 0.6 : 1 })}>
                <Text style={{ ...text, color: colors.primary, fontFamily: font.medium }}>{links.length ? "Link another phone" : "Link this phone"}</Text>
                {asking && <ActivityIndicator size="small" color={colors.textMuted} />}
              </Pressable>
            </Group>
          )}

          {links.length > 0 && (
            <View style={{ gap: 8 }}>
              <Text style={{ color: colors.textMuted, fontFamily: font.medium, fontSize: 13, marginLeft: 4 }}>LINKED</Text>
              <Group>
                {links.map((link) => (
                  <View key={link.handle} style={{ padding: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={text}>{prettyNumber(link.handle)}</Text>
                      {link.optedOut && <Text style={{ color: colors.textMuted, fontFamily: font.regular, fontSize: 13 }}>Texts stopped. Text your mates again to turn them back on.</Text>}
                    </View>
                    <Pressable accessibilityRole="button" accessibilityLabel={`Unlink ${prettyNumber(link.handle)}`} hitSlop={8} onPress={() => unlink(link)}>
                      <Text style={{ color: colors.error, fontFamily: font.semibold, fontSize: 15 }}>Unlink</Text>
                    </Pressable>
                  </View>
                ))}
              </Group>
            </View>
          )}

          <Text style={{ color: colors.textMuted, fontFamily: font.regular, fontSize: 13, lineHeight: 18 }}>
            Approvals and anything that needs the app come as a link that opens it. Text STOP any time to stop texts.
          </Text>
        </>
      )}
    </ScrollView>
  );
}
