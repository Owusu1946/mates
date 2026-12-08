import { useAuth } from "@clerk/expo";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { View } from "react-native";
import { router, usePathname } from "expo-router";
import { readCache, writeCache } from "../data/offline-cache";
import { useMates } from "../mates/data";
import { useTheme } from "../theme/provider";
import { onPlanRequired } from "../chat/background-chat";
import { useUsage } from "../usage/use-usage";
import { LeaderSetup } from "./leader-setup";

const READY = "leader-ready";

export function LeaderGate({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  const mates = useMates();
  const [ready, setReady] = useState(() => readCache<boolean>(READY)?.data === true);
  const leader = mates.data?.mates.find((mate) => mate.isDefault);
  const setup = useRef<typeof leader>(undefined);

  useEffect(() => {
    if (leader?.setupAt) writeCache(READY, true);
  }, [leader?.setupAt]);

  if (ready || (leader?.setupAt && !setup.current)) return <PlanAccessGate>{children}</PlanAccessGate>;
  if (mates.data && leader && (!leader.setupAt || setup.current)) {
    setup.current ??= leader;
    return <LeaderSetup leader={setup.current} presets={mates.data.presets} onDone={() => setReady(true)} />;
  }
  if (!mates.data && !mates.isError) return <View style={{ flex: 1, backgroundColor: colors.background }} />;
  return children;
}

function PlanAccessGate({ children }: { children: ReactNode }) {
  const { userId } = useAuth();
  const usage = useUsage();
  const pathname = usePathname();
  const openedForUser = useRef<string | null>(null);

  const openPaywall = useCallback(() => {
    if (!userId || pathname.includes("/paywall") || openedForUser.current === userId) return;
    openedForUser.current = userId;
    router.push({ pathname: "/paywall", params: { required: "1" } });
  }, [pathname, userId]);

  useEffect(() => onPlanRequired(openPaywall), [openPaywall]);

  useEffect(() => {
    if (usage.data?.plan.id !== "none") {
      if (openedForUser.current === userId) openedForUser.current = null;
      return;
    }
    openPaywall();
  }, [openPaywall, usage.data?.plan.id, userId]);

  return children;
}
