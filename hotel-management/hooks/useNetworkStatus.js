// hooks/useNetworkStatus.js

import { useState, useEffect } from "react";
import { Platform, NativeModules } from "react-native";
import { API_BASE_URL } from "../lib/graphql";

let NetInfoModule = null;
try {
  if (Platform.OS === "web" || NativeModules.RNCNetInfo) {
    NetInfoModule = require("@react-native-community/netinfo");
  }
} catch (e) {
  // NetInfo optional fallback
}

export function useNetworkStatus() {
  const [isOnline, setIsOnline] = useState(true);
  const [networkReady, setNetworkReady] = useState(false);

  useEffect(() => {
    let isMounted = true;

    const updateOnline = (value) => {
      if (!isMounted) return;
      setIsOnline(Boolean(value));
      setNetworkReady(true);
    };

    // A. Native NetInfo Module (when linked in dev build / web)
    if (NetInfoModule && NetInfoModule.addEventListener) {
      try {
        NetInfoModule.fetch()
          .then((state) => {
            if (isMounted && state) {
              updateOnline(state.isConnected && (state.isInternetReachable ?? true));
            }
          })
          .catch(() => {});

        const unsubscribe = NetInfoModule.addEventListener((state) => {
          if (isMounted && state) {
            updateOnline(state.isConnected && (state.isInternetReachable ?? true));
          }
        });

        return () => {
          isMounted = false;
          unsubscribe();
        };
      } catch (err) {
        console.warn("NetInfo listener error, using fallback ping:", err);
      }
    }

    // B. Fallback ping check (for unlinked dev client APK or web fallback).
    // Prefers the app's own backend health endpoint; falls back to Google's
    // generate_204 for networks that block it. Interval raised to 20s to cut
    // battery/data cost — NetInfo (path A) is the primary signal when linked.
    const ping = async (url, expectOk = true) => {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3000);
      try {
        const res = await fetch(url, {
          method: "HEAD",
          signal: controller.signal,
          cache: "no-store",
        });
        return expectOk ? res.ok : (res.ok || res.status === 204);
      } finally {
        clearTimeout(timeoutId);
      }
    };

    const checkStatus = async () => {
      if (Platform.OS === "web" && typeof window !== "undefined") {
        if (!navigator.onLine) {
          updateOnline(false);
          return;
        }
      }
      try {
        // Own backend first — also validates the API is reachable, not just
        // generic internet.
        const ownOk = await ping(`${API_BASE_URL}/health/live`).catch(() => false);
        if (ownOk) {
          updateOnline(true);
          return;
        }
        const googleOk = await ping("https://clients3.google.com/generate_204", false);
        updateOnline(googleOk);
      } catch (e) {
        updateOnline(false);
      }
    };

    checkStatus();
    const interval = setInterval(checkStatus, 20000);

    let handleOnline = null;
    let handleOffline = null;
    if (Platform.OS === "web" && typeof window !== "undefined") {
      handleOnline = () => { if (isMounted) { updateOnline(true); checkStatus(); } };
      handleOffline = () => { if (isMounted) updateOnline(false); };
      window.addEventListener("online", handleOnline);
      window.addEventListener("offline", handleOffline);
    }

    return () => {
      isMounted = false;
      clearInterval(interval);
      if (Platform.OS === "web" && typeof window !== "undefined") {
        if (handleOnline) window.removeEventListener("online", handleOnline);
        if (handleOffline) window.removeEventListener("offline", handleOffline);
      }
    };
  }, []);

  return { isOnline, networkReady };
}