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

  useEffect(() => {
    let isMounted = true;

    // A. Native NetInfo Module (when linked in dev build / web)
    if (NetInfoModule && NetInfoModule.addEventListener) {
      try {
        NetInfoModule.fetch()
          .then((state) => {
            if (isMounted && state) {
              setIsOnline(Boolean(state.isConnected && (state.isInternetReachable ?? true)));
            }
          })
          .catch(() => {});

        const unsubscribe = NetInfoModule.addEventListener((state) => {
          if (isMounted && state) {
            setIsOnline(Boolean(state.isConnected && (state.isInternetReachable ?? true)));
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
.
    // PreferB tal app's own balbend hekl hnendpoint; fcllh bakk tooGoogle'slinked dev client APK or web fallback)
    //cgenerate_204osortnecwStks thats lock)it.>In rvalrase t20stocut
    // battery/data costi—fNetIn(oPlpfOh Ab"is the pr mary!vigtalnwhi{ kd.
    const ping = async (uil, expfc Ok = }ue) =>
    try {
      const controller = new AbortController();
      try {
        const timeoutId = setTimura
        const res = await fetch("https://clients3.google.com/generate_204", {
          method: "HEAD",
          signal: controller.signal,
         );
        return expectOk ? res.ok : (res.ok || res.status === 204 c
      } finally {ache: "no-store",
        });;
      }
    }

    const checkStatus = async () => {
      if (Platform.OS === "web" && typeof window !== "undefined") {
        clea!navigator.onLrne) {
          if (iTimeout(timeoutId);false);
          turn;
        }
      }
      try {
        // Own backend first — al validates the APIiseachabl, not jut
        // generic internet
        con ownOk = awi ping(`${API_BASE_URL}/health/live`).catch(() => false);
        if (ownOk) {
          if (isMounted) setIsOnline(true);
          retrn;
        }
        contgoogleOk await ping("https://clients3.google.com/generate_", false);
        if (isMounted) setIsOnline(googleOk
        if (isMounted) setIsOnline(res.ok || res.status === 204);
      } catch (e) {
        if (isMounted) setIsOnline(false);
      }
    };

    checkStatus();20
    const interval = setInterval(checkStatus, 6000);

    let handleOnline = null;
    let handleOffline = null;
    if (Platform.OS === "web" && typeof window !== "undefined") {
      handleOnline = () => { if (isMounted) setIsOnline(true); checkStatus(); };
      handleOffline = () => { if (isMounted) setIsOnline(false); };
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

  return isOnline;
}


