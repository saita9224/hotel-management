// lib/graphql.js

import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  handleAuthFailure,
  getAccessToken,
  getRefreshToken,
  storeTokens,
} from "./authSession";

// ─────────────────────────────────────────────────────────────
// HOST CONFIGURATION
// ─────────────────────────────────────────────────────────────
//
// Which backend to hit is controlled explicitly by
// EXPO_PUBLIC_API_ENV, NOT by __DEV__ (which only reflects
// whether the Metro dev bundler is running — you can be on
// the dev bundler and still want to test production).
//
// Set in .env or via `EXPO_PUBLIC_API_ENV=production npx expo start`:
//   EXPO_PUBLIC_API_ENV=local        -> laptop LAN IP
//   EXPO_PUBLIC_API_ENV=production   -> api.bizzman.hoppers.ink
//
// Defaults to "production" if unset, so a real release build
// with no env var set does the safe thing.
// ─────────────────────────────────────────────────────────────

const API_ENV = process.env.EXPO_PUBLIC_API_ENV ?? "production";
const IS_LOCAL = API_ENV === "local";

const BASE_HOST = IS_LOCAL
  ? "172.22.236.69:8000"
  : "api.bizzman.hoppers.ink";

const PROTOCOL = IS_LOCAL ? "http" : "https";

// ...rest of the file (PUBLIC_URL, GRAPHQL_URL, _fetch, publicRequest,
// graphqlRequest) stays exactly the same, just with IS_LOCAL used
// anywhere __DEV__ was used before. ? "http" : "https";

// ─────────────────────────────────────────────────────────────
// PUBLIC URL — used BEFORE login: login, registration, OTP, google auth
// ─────────────────────────────────────────────────────────────

const PUBLIC_URL = `${PROTOCOL}://${BASE_HOST}/auth/`;

// ─────────────────────────────────────────────────────────────
// TENANT GRAPHQL URL
//
// Always the same host, dev or prod. The JWT alone determines
// which tenant schema the backend executes against — this app
// never needs to construct a tenant-specific host.
// ─────────────────────────────────────────────────────────────

const GRAPHQL_URL = `${PROTOCOL}://${BASE_HOST}/graphql/`;

// Base URL for non-GraphQL REST endpoints (e.g. tenant logo upload)
export const API_BASE_URL = `${PROTOCOL}://${BASE_HOST}`;

// ─────────────────────────────────────────────────────────────
// AUTH ERROR DETECTION
// ─────────────────────────────────────────────────────────────

const AUTH_ERROR_PATTERNS = [
  "authentication required",
  "not authenticated",
  "unauthorized",
  "invalid token",
  "token expired",
  "token has expired",
  "invalid or expired",
];

function isAuthErrorMessage(message) {
  const msg = String(message ?? "").toLowerCase();
  return AUTH_ERROR_PATTERNS.some((pattern) => msg.includes(pattern));
}

function authError(errors) {
  const err = new Error(errors[0]?.message || "Authentication required.");
  err.isAuthError = true;
  return err;
}

// ─────────────────────────────────────────────────────────────
// CORE FETCH
// ─────────────────────────────────────────────────────────────

async function _fetch(url, query, variables = {}, token = null, schemaName = null) {
  const headers = {
    "Content-Type": "application/json",
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  // X-Tenant is now just a fallback for non-JWT requests
  // (the backend's XTenantMiddleware). Harmless to keep sending.
  if (schemaName) {
    headers["X-Tenant"] = schemaName;
  }

  const response = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify({ query, variables }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Network error: ${response.status}`);
  }

  const json = await response.json();

  if (json.errors?.length > 0) {
    if (json.errors.some((error) => isAuthErrorMessage(error?.message))) {
      throw authError(json.errors);
    }

    throw new Error(json.errors[0]?.message || "GraphQL request failed.");
  }

  return json.data;
}

// ─────────────────────────────────────────────────────────────
// PUBLIC REQUEST
// ─────────────────────────────────────────────────────────────

export async function publicRequest(query, variables = {}) {
  try {
    return await _fetch(PUBLIC_URL, query, variables, null, null);
  } catch (error) {
    throw error;
  }
}

// ─────────────────────────────────────────────────────────────
// TOKEN REFRESH
//
// The backend rotates refresh tokens: every refreshToken call
// returns a NEW refresh token and invalidates the old one, so the
// stored pair must always be overwritten. Concurrent refreshes are
// deduplicated so parallel requests don't burn the token twice
// (replay of a rotated token revokes the whole session family).
// ─────────────────────────────────────────────────────────────

const REFRESH_MUTATION = `
  mutation RefreshToken($refreshToken: String!) {
    refreshToken(refreshToken: $refreshToken) {
      token
      refreshToken
    }
  }
`;

let refreshInFlight = null;

export async function refreshTokens() {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      const refreshToken = await getRefreshToken();
      if (!refreshToken) {
        throw new Error("No refresh token in storage.");
      }

      const data = await publicRequest(REFRESH_MUTATION, { refreshToken });
      const result = data.refreshToken;

      await storeTokens(result.token, result.refreshToken);
      return result.token;
    })().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

async function getAuthContext() {
  const schemaName = await AsyncStorage.getItem("schemaName");
  const token = await getAccessToken();

  if (!token) {
    throw new Error("No auth token found in storage.");
  }

  return { token, schemaName };
}

// Runs `send(token)` and, on an auth error, refreshes the access
// token once and retries. The session is only cleared when the
// refresh token itself is rejected or the retry still fails auth —
// transient network failures keep the stored session intact.
async function withAuthRetry(send) {
  const { token, schemaName } = await getAuthContext();

  try {
    return await send(token, schemaName);
  } catch (error) {
    if (!error?.isAuthError) throw error;

    let newToken;
    try {
      newToken = await refreshTokens();
    } catch (refreshError) {
      const isNetworkError = /network error|failed to fetch|network request failed/i.test(
        String(refreshError?.message ?? "")
      );
      if (!isNetworkError) {
        // Refresh token missing/expired/revoked — session is dead.
        await handleAuthFailure();
      }
      throw error;
    }

    try {
      return await send(newToken, schemaName);
    } catch (retryError) {
      if (retryError?.isAuthError) {
        await handleAuthFailure();
        throw error;
      }
      throw retryError;
    }
  }
}

// ─────────────────────────────────────────────────────────────
// AUTHENTICATED TENANT REQUEST
// ─────────────────────────────────────────────────────────────

export async function graphqlRequest(query, variables = {}) {
  return withAuthRetry((token, schemaName) =>
    _fetch(GRAPHQL_URL, query, variables, token, schemaName)
  );
}

// ─────────────────────────────────────────────────────────────
// AUTHENTICATED REST REQUEST
//
// For non-GraphQL endpoints (e.g. /finance/*, /api/tenants/*).
// Same Bearer + X-Tenant headers and refresh-retry behavior as
// graphqlRequest. Returns the raw Response — caller checks status.
// ─────────────────────────────────────────────────────────────

export async function restRequest(url, options = {}) {
  return withAuthRetry(async (token, schemaName) => {
    const headers = { ...(options.headers || {}) };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (schemaName) headers["X-Tenant"] = schemaName;

    const response = await fetch(url, { ...options, headers });

    if (response.status === 401) {
      const err = new Error("Unauthorized");
      err.isAuthError = true;
      throw err;
    }

    return response;
  });
}

// ─────────────────────────────────────────────────────────────
// AUTHENTICATED GRAPHQL MULTIPART UPLOAD REQUEST
// ─────────────────────────────────────────────────────────────

export async function graphqlUploadRequest(query, variables = {}, fileMap = {}) {
  const send = async (token, schemaName) => {
    const formData = new FormData();

    formData.append("operations", JSON.stringify({ query, variables }));

    const map = {};
    const fileKeys = Object.keys(fileMap);
    fileKeys.forEach((key) => {
      map[key] = [fileMap[key].path];
    });
    formData.append("map", JSON.stringify(map));

    fileKeys.forEach((key) => {
      const fileObj = fileMap[key].file;
      formData.append(key, fileObj);
    });

    const headers = {};
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    if (schemaName) {
      headers["X-Tenant"] = schemaName;
    }

    const response = await fetch(GRAPHQL_URL, {
      method: "POST",
      headers,
      body: formData,
    });

    if (!response.ok) {
      throw new Error(`Network error: ${response.status}`);
    }

    const json = await response.json();

    if (json.errors?.length > 0) {
      if (json.errors.some((error) => isAuthErrorMessage(error?.message))) {
        throw authError(json.errors);
      }
      throw new Error(json.errors[0]?.message || "GraphQL upload request failed.");
    }

    return json.data;
  };

  return withAuthRetry(send);
}