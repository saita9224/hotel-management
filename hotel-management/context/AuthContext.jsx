import React, { createContext, useContext, useEffect, useState } from "react";
import { Q } from "@nozbe/watermelondb";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  publicRequest,
  refreshTokens,
} from "../lib/graphql";
import {
  AUTH_STORAGE_KEYS,
  clearStoredSession,
  subscribeToAuthFailure,
  hasPinSet,
  setPin as setPinStorage,
  verifyPin as verifyPinStorage,
  clearPin,
  storeTokens,
  getAccessToken,
  getRefreshToken,
} from "../lib/authSession";
import database from "../database";
import { SyncQueue } from "../database/syncQueue";
import { fetchBusinessDetails, normalizeLogoUrl } from "../services/businessService";
import { getBusinessInfo, saveBusinessInfo } from "../services/businessInfoStore";

const AuthContext = createContext();

// Tables that must survive logout's unsafeResetDatabase(): business_info
// caches the tenant logo/name, and mutation_queue holds unsynced offline
// writes (including pending logo uploads) that would otherwise be lost.
const PRESERVED_TABLES = ["business_info", "mutation_queue"];

const snapshotTableRows = async (tableName) => {
  try {
    const records = await database.get(tableName).query().fetch();
    return records.map((r) => ({ ...r._raw }));
  } catch {
    return [];
  }
};

const restoreTableRows = async (tableName, raws) => {
  if (!raws || raws.length === 0) return;
  const collection = database.get(tableName);
  await database.write(async () => {
    for (const raw of raws) {
      await collection.create((record) => {
        record._raw.id = raw.id;
        for (const key of Object.keys(raw)) {
          if (key === "id" || key.startsWith("_")) continue;
          record._raw[key] = raw[key];
        }
      });
    }
  });
};

const GOOGLE_AUTH_MUTATION = `
  mutation GoogleAuth($idToken: String!, $businessName: String) {
    googleAuth(idToken: $idToken, businessName: $businessName) {
      token
      refreshToken
      userId
      name
      email
      roles
      permissions
      schemaName
      isNewUser
    }
  }
`;

const LOGIN_MUTATION = `
  mutation Login($email: String!, $password: String!) {
    login(email: $email, password: $password) {
      __typename
      ... on LoginPayload {
        token
        refreshToken
        userId
        name
        email
        roles
        permissions
        schemaName
        isEmailVerified
      }
      ... on LoginChoicePayload {
        message
        choices {
          schemaName
          businessName
        }
      }
    }
  }
`;

const LOGOUT_MUTATION = `
  mutation Logout($refreshToken: String!) {
    logout(refreshToken: $refreshToken) {
      message
    }
  }
`;

const RESET_PASSWORD_MUTATION = `
  mutation ResetPassword($email: String!, $pin: String!, $newPassword: String!, $schemaName: String) {
    resetPassword(email: $email, pin: $pin, newPassword: $newPassword, schemaName: $schemaName) {
      __typename
      ... on ResetPasswordPayload {
        token
        refreshToken
        userId
        name
        email
        roles
        permissions
        schemaName
      }
      ... on PasswordResetChoicePayload {
        message
        choices {
          schemaName
          businessName
        }
      }
    }
  }
`;

const LOGIN_WITH_BUSINESS_MUTATION = `
  mutation LoginWithBusiness($email: String!, $password: String!, $schemaName: String!) {
    loginWithBusiness(email: $email, password: $password, schemaName: $schemaName) {
      token
      refreshToken
      userId
      name
      email
      roles
      permissions
      schemaName
      isEmailVerified
    }
  }
`;

export function AuthProvider({ children }) {
  const [token,           setToken]          = useState(null);
  const [schemaName,      setSchemaName]      = useState(null);
  const [userId,          setUserId]          = useState(null);
  const [name,            setName]            = useState(null);
  const [roles,           setRoles]           = useState([]);
  const [permissions,     setPermissions]     = useState([]);
  const [isEmailVerified, setIsEmailVerified] = useState(true);
  const [loading,         setLoading]         = useState(true);
  const [business,        setBusiness]        = useState(null);

  // --- PIN gate / local session state ---
  const [pinIsSet,    setPinIsSet]    = useState(null);
  const [pinVerified, setPinVerified] = useState(false);

  const clearSessionState = () => {
    setToken(null);
    setSchemaName(null);
    setUserId(null);
    setName(null);
    setRoles([]);
    setPermissions([]);
    setIsEmailVerified(true);
    setBusiness(null);
  };

  const loadCachedBusiness = async (sName) => {
    if (!sName) return;
    try {
      const cached = await getBusinessInfo(sName);
      if (cached) {
        setBusiness({
          name: cached.name || null,
          logo: normalizeLogoUrl(cached.logoPending ? cached.logoLocalUri : cached.logo),
        });
      }
    } catch (e) {
      console.warn("Failed to load cached business details:", e);
    }
  };

  const refreshBusiness = async (sName = schemaName) => {
    if (!sName) return;
    try {
      const details = await fetchBusinessDetails();
      if (details) {
        // Don't clobber a locally-picked logo whose upload is still pending
        const stored = await getBusinessInfo(sName);
        const effectiveLogo = normalizeLogoUrl(
          details.logo ||
          (stored?.logoPending ? stored.logoLocalUri : stored?.logo) ||
          null
        );
        const merged = { ...details, logo: effectiveLogo };
        setBusiness(merged);
        await saveBusinessInfo(sName, {
          name: merged.name,
          logo: merged.logo,
          logoLocalUri: stored?.logoLocalUri || null,
          logoPending: stored?.logoPending || false,
        });
      }
    } catch (e) {
      // If offline, fallback silently to cached info already in state/WatermelonDB
    }
  };

  const updateBusinessLogoState = async (newLogoUrl, isOffline = false, fileObj = null) => {
    const normalizedUrl = normalizeLogoUrl(newLogoUrl);
    const updated = { ...(business || {}), logo: normalizedUrl };
    setBusiness(updated);
    if (schemaName) {
      const isLocalUri = (uri) => typeof uri === "string" && (uri.startsWith("file") || uri.startsWith("content"));
      const prevRemoteLogo = isLocalUri(business?.logo) ? null : business?.logo || null;
      await saveBusinessInfo(schemaName, {
        name: updated.name || null,
        logo: isOffline ? prevRemoteLogo : normalizedUrl,
        logoLocalUri: isOffline ? normalizedUrl : null,
        logoPending: isOffline,
      });
    }

    if (isOffline && fileObj) {
      await SyncQueue.enqueue("UPDATE_BUSINESS_LOGO", {
        ...fileObj,
        schema_name: schemaName,
        local_uri: newLogoUrl,
      });
    }
  };

  const refreshPinStatus = async () => {
    const isSet = await hasPinSet();
    setPinIsSet(isSet);
    return isSet;
  };

  useEffect(() => {
    const restoreSession = async () => {
      try {
        const pairs  = await AsyncStorage.multiGet(AUTH_STORAGE_KEYS);
        const stored = Object.fromEntries(pairs.map(([k, v]) => [k, v]));

        const accessToken  = await getAccessToken();
        const refreshToken = await getRefreshToken();

        if (stored.schemaName && (accessToken || refreshToken)) {
          // Exchange the refresh token for a fresh access token on
          // every cold start — the stored access token may be expired.
          // If refresh fails (offline, revoked), fall back to the
          // stored access token; requests will retry-refresh later.
          let sessionToken = accessToken;
          if (refreshToken) {
            try {
              sessionToken = await refreshTokens();
            } catch {
              // keep accessToken if we have one
            }
          }

          if (!sessionToken) {
            await clearStoredSession();
            clearSessionState();
          } else {
            setToken(sessionToken);
            setSchemaName(stored.schemaName);
            setRoles(stored.roles           ? JSON.parse(stored.roles)       : []);
            setPermissions(stored.permissions ? JSON.parse(stored.permissions) : []);
            setIsEmailVerified(
              stored.isEmailVerified !== null && stored.isEmailVerified !== undefined
                ? JSON.parse(stored.isEmailVerified)
                : true
            );
            await loadCachedBusiness(stored.schemaName);
            await refreshPinStatus();
            refreshBusiness(stored.schemaName);
          }
        } else {
          await clearStoredSession();
          clearSessionState();
        }
      } catch (err) {
        await clearStoredSession();
        clearSessionState();
      } finally {
        setLoading(false);
      }
    };
    restoreSession();
  }, []);

  useEffect(() => {
    return subscribeToAuthFailure(() => {
      clearSessionState();
    });
  }, []);

  // Observe business_info in WatermelonDB so background logo syncs
  // (syncService) update the UI without requiring a restart.
  useEffect(() => {
    if (!schemaName) return;
    let subscription;
    const setup = async () => {
      try {
        const observable = database
          .get("business_info")
          .query(Q.where("schema_name", schemaName))
          .observe();
        subscription = observable.subscribe((records) => {
          const record = records[0];
          if (!record) return;
          setBusiness((prev) => ({
            ...(prev || {}),
            name: record.name || prev?.name || null,
            logo: normalizeLogoUrl(record.logoPending ? record.logoLocalUri : record.logo),
          }));
        });
      } catch (e) {
        console.warn("business_info observer failed:", e);
      }
    };
    setup();
    return () => subscription?.unsubscribe();
  }, [schemaName]);

  const applySession = async (result) => {
    const verified = result.isEmailVerified ?? true;

    // Tokens go to SecureStore; only non-sensitive fields stay in
    // AsyncStorage.
    await storeTokens(result.token, result.refreshToken);
    await AsyncStorage.multiSet([
      ["schemaName",      result.schemaName],
      ["roles",           JSON.stringify(result.roles)],
      ["permissions",     JSON.stringify(result.permissions)],
      ["isEmailVerified", JSON.stringify(verified)],
    ]);
    setToken(result.token);
    setSchemaName(result.schemaName);
    setUserId(result.userId       ?? null);
    setName(result.name           ?? null);
    setRoles(result.roles         ?? []);
    setPermissions(result.permissions ?? []);
    setIsEmailVerified(verified);

    await loadCachedBusiness(result.schemaName);
    await refreshPinStatus();
    refreshBusiness(result.schemaName);
  };

  const login = async (email, password) => {
    const data = await publicRequest(LOGIN_MUTATION, { email, password });
    const result = data.login;

    if (result.__typename === "LoginChoicePayload") {
      return {
        requiresChoice: true,
        message: result.message,
        choices: result.choices,
      };
    }

    await applySession(result);
    return { requiresChoice: false, ...result };
  };

  const loginWithBusiness = async (email, password, schemaName) => {
    const data = await publicRequest(LOGIN_WITH_BUSINESS_MUTATION, {
      email,
      password,
      schemaName,
    });

    const result = data.loginWithBusiness;
    await applySession(result);
    return result;
  };

  const googleSignIn = async (idToken, businessName = null) => {
    const data = await publicRequest(GOOGLE_AUTH_MUTATION, {
      idToken,
      ...(businessName ? { businessName } : {}),
    });

    const result = data.googleAuth;
    await applySession(result);
    return result;
  };

  const requestPasswordReset = async (email) => {
    const data = await publicRequest(`
      mutation RequestPasswordReset($email: String!) {
        requestPasswordReset(email: $email) {
          message
          email
        }
      }
    `, { email });
    return data.requestPasswordReset;
  };

  const resetPassword = async (email, pin, newPassword, schemaName = null) => {
    const data = await publicRequest(RESET_PASSWORD_MUTATION, {
      email,
      pin,
      newPassword,
      schemaName,
    });

    const result = data.resetPassword;

    if (result.__typename === "PasswordResetChoicePayload") {
      return {
        requiresChoice: true,
        message: result.message,
        choices: result.choices,
      };
    }

    await applySession(result);
    return { requiresChoice: false, ...result };
  };

  const markEmailVerified = async () => {
    setIsEmailVerified(true);
    await AsyncStorage.setItem("isEmailVerified", JSON.stringify(true));
  };

  const logout = async () => {
    // Revoke the refresh token server-side so it can't be reused.
    // Fire-and-forget with a short timeout — never block logout on
    // network conditions.
    try {
      const refreshToken = await getRefreshToken();
      if (refreshToken) {
        publicRequest(LOGOUT_MUTATION, { refreshToken }).catch(() => {});
      }
    } catch {}

    try {
      const pendingCount = await SyncQueue.getCount();
      if (pendingCount > 0) {
        console.warn(`User logging out with ${pendingCount} unsynced mutations.`);
      }
    } catch (e) {
      // Ignore count fetch errors during logout
    }

    await clearStoredSession();
    clearSessionState();
    setPinVerified(false);

    const preserved = {};
    for (const tableName of PRESERVED_TABLES) {
      preserved[tableName] = await snapshotTableRows(tableName);
    }

    let resetSucceeded = false;
    try {
      await database.write(async () => {
        await database.unsafeResetDatabase();
      });
      resetSucceeded = true;
    } catch (err) {
      console.error("Failed to reset local database on logout:", err);
    }

    if (resetSucceeded) {
      for (const tableName of PRESERVED_TABLES) {
        try {
          await restoreTableRows(tableName, preserved[tableName]);
        } catch (err) {
          console.error(`Failed to restore ${tableName} after logout reset:`, err);
        }
      }
    }
  };

  const setDevicePin = async (pin) => {
    await setPinStorage(pin);
    setPinIsSet(true);
    setPinVerified(true);
  };

  const verifyDevicePin = async (pin) => {
    const result = await verifyPinStorage(pin);
    if (result.success) setPinVerified(true);
    return result;
  };

  const forgotPin = async () => {
    await clearPin();
    setPinIsSet(false);
    setPinVerified(false);
    await logout();
  };

  return (
    <AuthContext.Provider value={{
      token,
      schemaName,
      userId,
      name,
      roles,
      permissions,
      isEmailVerified,
      loading,
      isAuthenticated: !!token,
      business,
      refreshBusiness,
      updateBusinessLogoState,

      pinIsSet,
      pinVerified,
      setDevicePin,
      verifyDevicePin,
      forgotPin,

      login,
      loginWithBusiness,
      googleSignIn,
      logout,
      markEmailVerified,
      applySession,
      requestPasswordReset,
      resetPassword,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}