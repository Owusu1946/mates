import * as Clipboard from "expo-clipboard";
import { Stack, useLocalSearchParams } from "expo-router";
import { useEffect, useState, type ReactNode } from "react";
import { ActivityIndicator, Alert, Linking, Platform, Pressable, ScrollView, Share, Text, TextInput, View } from "react-native";
import { haptic } from "../../src/haptics";
import { addressOf, SITES_DOMAIN, typedName, useSite, type NameAnswer, type Site, type SiteResult } from "../../src/code/use-site";
import { useTheme } from "../../src/theme/provider";

/**
 * A cloud project's site on the phone: the first time, the name it lives at, checked as you type;
 * after that, its link to share (WhatsApp, Instagram), updates to publish, your own domain's DNS
 * records, its history, and taking it down. The desktop's SiteDialog, as a sheet.
 */

const font = { regular: "DMSans_400Regular", medium: "DMSans_500Medium", semibold: "DMSans_600SemiBold" };

export default function SiteScreen() {
  const params = useLocalSearchParams<{ projectId: string; name?: string }>();
  const { colors } = useTheme();
  const site = useSite(params.projectId);
  const current = site.data?.site ?? null;
  return (
    <>
      <Stack.Screen options={{ title: current ? "Your site" : "Name your site" }} />
      <ScrollView contentInsetAdjustmentBehavior="automatic" keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, gap: 20 }} style={{ backgroundColor: colors.background }}>
        {!site.data ? (
          site.error ? <Note>Couldn’t load the site. Pull down or try again in a moment.</Note> : <ActivityIndicator />
        ) : current ? (
          <SitePanel site={current} api={site} />
        ) : (
          <NameStep api={site} projectName={params.name ?? "Your project"} />
        )}
      </ScrollView>
    </>
  );
}

type SiteApi = ReturnType<typeof useSite>;

function Note({ children, tone }: { children: ReactNode; tone?: "error" | "ok" | "wait" }) {
  const { colors, isDark } = useTheme();
  const color = tone === "error" ? colors.error : tone === "ok" ? (isDark ? "#6ee7a0" : "#18733c") : tone === "wait" ? "#E5A36F" : colors.textSecondary;
  return <Text style={{ color, fontFamily: font.regular, fontSize: 14, lineHeight: 20 }}>{children}</Text>;
}

function Action({ label, onPress, strong = false, danger = false, busy = false, disabled = false }: { label: string; onPress: () => void; strong?: boolean; danger?: boolean; busy?: boolean; disabled?: boolean }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled || busy}
      onPress={() => {
        haptic.light();
        onPress();
      }}
      style={({ pressed }) => ({ height: 44, paddingHorizontal: 18, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: strong ? colors.text : colors.surface, borderWidth: strong ? 0 : 1, borderColor: colors.border, opacity: disabled ? 0.45 : pressed ? 0.75 : 1 })}
    >
      {busy ? <ActivityIndicator color={strong ? colors.background : colors.text} /> : <Text style={{ color: strong ? colors.background : danger ? colors.error : colors.text, fontFamily: font.semibold, fontSize: 15 }}>{label}</Text>}
    </Pressable>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: 10, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 18 }}>
      <Text style={{ color: colors.textMuted, fontFamily: font.medium, fontSize: 13 }}>{title}</Text>
      {children}
    </View>
  );
}

function Field(props: { value: string; onChangeText: (text: string) => void; placeholder: string; suffix?: string; autoFocus?: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, paddingHorizontal: 14, height: 50 }}>
      <TextInput
        value={props.value}
        onChangeText={props.onChangeText}
        placeholder={props.placeholder}
        placeholderTextColor={colors.textMuted}
        autoCapitalize="none"
        autoCorrect={false}
        autoFocus={props.autoFocus}
        keyboardType={Platform.OS === "ios" ? "url" : "default"}
        style={{ flex: 1, color: colors.text, fontFamily: font.medium, fontSize: 16 }}
      />
      {props.suffix && <Text style={{ color: colors.textMuted, fontFamily: font.medium, fontSize: 16 }}>{props.suffix}</Text>}
    </View>
  );
}

function NameStep({ api, projectName }: { api: SiteApi; projectName: string }) {
  const [name, setName] = useState(api.data?.suggestions[0] ?? "");
  const [check, setCheck] = useState<NameAnswer | null>(null);
  const [problem, setProblem] = useState<{ error: string; suggestions: string[] } | null>(null);
  const [publishing, setPublishing] = useState(false);

  // Checked a moment after you stop typing.
  useEffect(() => {
    setCheck(null);
    setProblem(null);
    if (!name) return;
    const stop = new AbortController();
    const timer = setTimeout(() => void api.checkName(name, stop.signal).then(setCheck, () => undefined), 350);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [api.checkName, name]);

  const publish = async () => {
    setPublishing(true);
    const result = await api.publish(name);
    setPublishing(false);
    if ("error" in result) setProblem(result);
    else haptic.success();
  };
  const taken = problem ?? (check && !check.available ? check : null);

  return (
    <View style={{ gap: 14 }}>
      <Note>Pick the address {projectName} goes live at. Anyone with the link can see it.</Note>
      <Field value={name} onChangeText={(text) => setName(typedName(text))} placeholder="bakery" suffix={`.${SITES_DOMAIN}`} autoFocus />
      {taken ? <Note tone="error">{taken.error}</Note> : check?.available ? <Note tone="ok">Available</Note> : null}
      {taken && taken.suggestions.length > 0 && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {taken.suggestions.map((suggestion) => (
            <Action key={suggestion} label={suggestion} onPress={() => setName(suggestion)} />
          ))}
        </View>
      )}
      <Action label="Publish" strong busy={publishing} disabled={!check?.available} onPress={() => void publish()} />
    </View>
  );
}

function SitePanel({ site, api }: { site: Site; api: SiteApi }) {
  const { colors } = useTheme();
  const [busy, setBusy] = useState<"publish" | "domain" | "unpublish" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [domain, setDomain] = useState("");
  const run = async (what: NonNullable<typeof busy>, action: () => Promise<SiteResult>) => {
    setBusy(what);
    setProblem(null);
    const result = await action();
    setBusy(null);
    if ("error" in result) setProblem(result.error);
    return result;
  };

  const live = site.status === "live";
  const down = site.status === "unpublished";
  const url = site.domain?.status === "live" ? `https://${site.domain.name}` : site.url;
  const share = () => void Share.share(Platform.OS === "ios" ? { url } : { message: url }).catch(() => undefined);
  const takeDown = () =>
    Alert.alert("Take the site down?", `${addressOf(site.url)} stops working for everyone. You can publish it again later.`, [
      { text: "Keep it", style: "cancel" },
      { text: "Take it down", style: "destructive", onPress: () => void run("unpublish", api.unpublish) },
    ]);

  return (
    <View style={{ gap: 20 }}>
      <View style={{ gap: 8 }}>
        <Text selectable style={{ color: live ? colors.text : colors.textMuted, fontFamily: "Menlo", fontSize: 16 }}>
          {addressOf(url)}
        </Text>
        {site.status === "publishing" ? (
          <Note>Building and putting it live. This takes a minute or two.</Note>
        ) : down ? (
          <Note>Not published. Publishing brings it back at the same address.</Note>
        ) : site.status === "failed" ? (
          <Note tone="error">{site.error ?? "It didn’t go live."}</Note>
        ) : (
          <>
            <Note tone="ok">Live</Note>
            {site.error && <Note tone="error">The last update didn’t go live: {site.error}</Note>}
          </>
        )}
      </View>

      {live && (
        <View style={{ flexDirection: "row", gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Action label="Share" strong onPress={share} />
          </View>
          <View style={{ flex: 1 }}>
            <Action label="Open" onPress={() => void Linking.openURL(url)} />
          </View>
        </View>
      )}

      {(site.behind || down || (site.status === "failed" && !site.publishedAt)) && (
        <View style={{ gap: 8 }}>
          <Note>{down ? "It’s down." : site.behind ? "The project changed since it was published." : "Fix what stopped it, then try again."}</Note>
          <Action label={down || !site.publishedAt ? "Publish" : "Publish update"} strong={!live} busy={busy === "publish"} onPress={() => void run("publish", () => api.publish())} />
        </View>
      )}
      {problem && <Note tone="error">{problem}</Note>}

      {!down && (
        <Section title="Your own domain">
          {site.domain ? (
            <>
              <Text style={{ color: colors.text, fontFamily: "Menlo", fontSize: 15 }}>{site.domain.name}</Text>
              {site.domain.status === "live" ? (
                <Note tone="ok">Live</Note>
              ) : (
                <>
                  <Note tone="wait">Waiting for DNS</Note>
                  <Note>Add these records where you bought the domain, under its DNS settings. Tap a value to copy it. It goes live by itself once they’re found, usually within an hour.</Note>
                  {site.domain.records.map((record) => (
                    <Pressable
                      key={`${record.type}:${record.host}:${record.value}`}
                      onPress={() => {
                        void Clipboard.setStringAsync(record.value);
                        haptic.light();
                      }}
                      style={{ gap: 2, borderRadius: 12, borderWidth: 1, borderColor: colors.border, padding: 12 }}
                    >
                      <Text style={{ color: colors.textMuted, fontFamily: font.medium, fontSize: 12.5 }}>
                        {record.type} · Host {record.host}
                      </Text>
                      <Text style={{ color: colors.text, fontFamily: "Menlo", fontSize: 13 }}>{record.value}</Text>
                    </Pressable>
                  ))}
                </>
              )}
              <Action label="Remove domain" busy={busy === "domain"} onPress={() => void run("domain", api.removeDomain)} />
            </>
          ) : live ? (
            <>
              <Field value={domain} onChangeText={setDomain} placeholder="bakerygh.com" />
              <Action label="Add domain" busy={busy === "domain"} disabled={!domain.trim()} onPress={() => void run("domain", () => api.setDomain(domain.trim())).then((result) => "site" in result && setDomain(""))} />
            </>
          ) : (
            <Note>Once the site is live, you can put it at a domain you own.</Note>
          )}
        </Section>
      )}

      {(api.data?.publishes.length ?? 0) > 0 && (
        <Section title="History">
          {api.data!.publishes.map((publish) => (
            <Note key={publish.id} tone={publish.status === "failed" ? "error" : undefined}>
              {publish.status === "building" ? "Building now" : publish.status === "failed" ? "Didn’t go live" : "Went live"} · {new Date(publish.readyAt ?? publish.createdAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}
            </Note>
          ))}
        </Section>
      )}

      {!down && site.status !== "publishing" && <Action label="Take the site down" danger busy={busy === "unpublish"} onPress={takeDown} />}
    </View>
  );
}
