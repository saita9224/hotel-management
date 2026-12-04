// app/_layout.jsx

import { Stack, useRouter, useSegments, useRootNavigationState } from "expo-router";
import { useEffect } from "react";
import { View, ActivityIndicator } from "react-native";
import { SafeAreaInsetsContext, initialWindowMetrics } from "react-native-safe-area-context";

import { AuthProvider, useAuth } from "../context/AuthContext";
import { OfflineProvider } from "../context/OfflineContext";
import { HRProvider } from "../context/HRContext";
import { DatabaseProvider } from "../database/DatabaseProvider";
import { database } from "../database";
import SyncStatusBanner from "../components/SyncStatusBanner";

function LoadingScreen() {
  return (
    <View style={{ flex: 1, justifyContent: "center", alignItems: "center" }}>
      <ActivityIndicator size="large" />
    </View>
  );
}

function RouteGuard({ children }) {
  const { loading, isAuthenticated, pinIsSet, pinVerified } = useAuth();
  const segments = useSegments();
  const router = useRouter();
  const rootNavigationState = useRootNavigationState();

  const inAuthGroup = segments[0] === "(auth)";
  const inSecurityGroup = segments[0] === "(security)";
  const inTabsGroup = segments[0] === "(tabs)";
  const segmentKey = segments.join("/");

  const stillLoading = loading || (isAuthenticated && pinIsSet === null);

  useEffect(() => {
    if (!rootNavigationState?.key) return;
    if (stillLoading) return;

    if (!isAuthenticated) {
      if (!inAuthGroup) router.replace("/(auth)/login");
      return;
    }

    if (!pinIsSet) {
      if (!inSecurityGroup) router.replace("/(security)/create-pin");
      return;
    }

    if (!pinVerified) {
      if (!inSecurityGroup) router.replace("/(security)/unlock");
      return;
    }

    if (inSecurityGroup || inAuthGroup) {
      router.replace("/(tabs)/");
    }
  }, [
    rootNavigationState?.key,
    stillLoading,
    isAuthenticated,
    pinIsSet,
    pinVerified,
    inAuthGroup,
    inSecurityGroup,
    inTabsGroup,
    router,
    segmentKey,
  ]);

  if (!rootNavigationState?.key || stillLoading) {
    return <LoadingScreen />;
  }

  return children;
}

const FALLBACK_INSETS = { top: 0, right: 0, bottom: 0, left: 0 };
const NAV_INSETS = {
  ...(initialWindowMetrics?.insets ?? FALLBACK_INSETS),
  top: 0,
};

export default function RootLayout() {
  return (
    <AuthProvider>
      <DatabaseProvider database={database}>
        <OfflineProvider>
          <HRProvider>
            <RouteGuard>
              <View style={{ flex: 1 }}>
                <SyncStatusBanner />
                <SafeAreaInsetsContext.Provider value={NAV_INSETS}>
                <Stack screenOptions={{ headerShown: false }}>
                  <Stack.Screen name="(auth)" options={{ headerShown: false }} />
                  <Stack.Screen name="(security)" options={{ headerShown: false }} />
                  <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
                  <Stack.Screen name="hr" options={{ headerShown: false }} />
                  <Stack.Screen name="recipes" options={{ headerShown: false }} />
                  <Stack.Screen name="menu-modal" options={{ headerShown: false, presentation: 'modal' }} />
                  <Stack.Screen name="sync-queue" options={{ headerShown: false }} />
                </Stack>
                </SafeAreaInsetsContext.Provider>
              </View>
            </RouteGuard>
          </HRProvider>
        </OfflineProvider>
      </DatabaseProvider>
    </AuthProvider>
  );
}

