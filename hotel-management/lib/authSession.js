// lib/authSession.js

import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import * as Crypto from "expo-crypto";

// Non-sensitive session fields stay in AsyncStorage.
// Tokens live in SecureStore (Keychain/Keystore).
export const AUTH_STORAGE_KEYS = ["schemaName", "roles", "permissions", "isEmailVerified"];

// Legacy key from before tokens moved to SecureStore — still removed on clear.
const LEGACY_TOKEN_KEY = "token";

const ACCESS_TOKEN_KEY = "accessToken";
const REFRESH_TOKEN_KEY = "refreshToken";

const listeners = new Set();

export function subscribeToAuthFailure(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export async function storeTokens(accessToken, refreshToken) {
  await SecureStore.setItemAsync(ACCESS_TOKEN_KEY, accessToken);
  if (refreshToken) {
    await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, refreshToken);
  } else {
    // No refresh token in the response — drop any stale one so a
    // previous session's token can't be reused.
    await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY).catch(() => {});
  }
}

export async function getAccessToken() {
  return SecureStore.getItemAsync(ACCESS_TOKEN_KEY);
}

export async function getRefreshToken() {
  return SecureStore.getItemAsync(REFRESH_TOKEN_KEY);
}

export async function clearStoredSession() {
  await AsyncStorage.multiRemove([...AUTH_STORAGE_KEYS, LEGACY_TOKEN_KEY]);
  await SecureStore.deleteItemAsync(ACCESS_TOKEN_KEY).catch(() => {});
  await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY).catch(() => {});
}

export async function handleAuthFailure() {
  await clearStoredSession();
  listeners.forEach((listener) => listener());
}

const PIN_HASH_KEY = "pinHash";
const PIN_SALT_KEY = "pinSalt";
const PIN_ATTEMPTS_KEY = "pinFailedAttempts";
const PIN_LOCKOUT_UNTIL_KEY = "pinLockoutUntil";

const MAX_PIN_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 5 * 60 * 1000; // 5 minutes

// Per-install random salt so short PINs aren't trivially rainbow-tabled.
// Stored separately in SecureStore; the hash is SHA256(salt + pin).
async function getOrCreatePinSalt() {
  let salt = await SecureStore.getItemAsync(PIN_SALT_KEY);
  if (!salt) {
    const bytes = await Crypto.getRandomBytesAsync(16);
    salt = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    await SecureStore.setItemAsync(PIN_SALT_KEY, salt);
  }
  return salt;
}

async function hashPin(pin) {
  const salt = await getOrCreatePinSalt();
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${salt}:${pin}`);
}

// Legacy unsalted hash (pre-salt installs). Only used to verify an old
// stored hash once, then the PIN is re-saved with a salt.
async function legacyHashPin(pin) {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, pin);
}

export async function hasPinSet() {
  const hash = await SecureStore.getItemAsync(PIN_HASH_KEY);
  return !!hash;
}

export async function setPin(pin) {
  const hash = await hashPin(pin);
  await SecureStore.setItemAsync(PIN_HASH_KEY, hash);
  await SecureStore.deleteItemAsync(PIN_ATTEMPTS_KEY).catch(() => {});
  await SecureStore.deleteItemAsync(PIN_LOCKOUT_UNTIL_KEY).catch(() => {});
}

export async function clearPin() {
  await SecureStore.deleteItemAsync(PIN_HASH_KEY).catch(() => {});
  await SecureStore.deleteItemAsync(PIN_SALT_KEY).catch(() => {});
  await SecureStore.deleteItemAsync(PIN_ATTEMPTS_KEY).catch(() => {});
  await SecureStore.deleteItemAsync(PIN_LOCKOUT_UNTIL_KEY).catch(() => {});
}

export async function getPinLockout() {
  const until = await SecureStore.getItemAsync(PIN_LOCKOUT_UNTIL_KEY);
  if (!until) return null;

  const untilMs = parseInt(until, 10);
  if (Date.now() >= untilMs) {
    await SecureStore.deleteItemAsync(PIN_LOCKOUT_UNTIL_KEY).catch(() => {});
    await SecureStore.deleteItemAsync(PIN_ATTEMPTS_KEY).catch(() => {});
    return null;
  }
  return untilMs;
}

export async function verifyPin(pin) {
  const lockedUntil = await getPinLockout();
  if (lockedUntil) {
    return { success: false, lockedUntil };
  }

  const storedHash = await SecureStore.getItemAsync(PIN_HASH_KEY);
  const candidateHash = await hashPin(pin);

  if (storedHash && candidateHash === storedHash) {
    await SecureStore.deleteItemAsync(PIN_ATTEMPTS_KEY).catch(() => {});
    return { success: true };
  }

  const attemptsRaw = await SecureStore.getItemAsync(PIN_ATTEMPTS_KEY);
  const attempts = (attemptsRaw ? parseInt(attemptsRaw, 10) : 0) + 1;

  if (attempts >= MAX_PIN_ATTEMPTS) {
    const lockedUntilMs = Date.now() + LOCKOUT_DURATION_MS;
    await SecureStore.setItemAsync(PIN_LOCKOUT_UNTIL_KEY, String(lockedUntilMs));
    await SecureStore.deleteItemAsync(PIN_ATTEMPTS_KEY).catch(() => {});
    return { success: false, lockedUntil: lockedUntilMs };
  }

  await SecureStore.setItemAsync(PIN_ATTEMPTS_KEY, String(attempts));
  return { success: false, attemptsRemaining: MAX_PIN_ATTEMPTS - attempts };
}
  const attemptsRaw = await SecureStore.getItemAsync(PIN_ATTEMPTS_KEY);
  const attempts = (attemptsRaw ? parseInt(attemptsRaw, 10) : 0) + 1;

  if (attempts >= MAX_PIN_ATTEMPTS) {
    const lockedUntilMs = Date.now() + LOCKOUT_DURATION_MS;
    await SecureStore.setItemAsync(PIN_LOCKOUT_UNTIL_KEY, String(lockedUntilMs));
    await SecureStore.deleteItemAsync(PIN_ATTEMPTS_KEY).catch(() => {});
    return { success: false, lockedUntil: lockedUntilMs };
  }

  await SecureStore.setItemAsync(PIN_ATTEMPTS_KEY, String(attempts));
  return { success: false, attemptsRemaining: MAX_PIN_ATTEMPTS - attempts };
}