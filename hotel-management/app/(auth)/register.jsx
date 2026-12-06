// app/(auth)/register.jsx

import React, { useEffect, useRef, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  View, Text, TextInput, TouchableOpacity,
  StyleSheet, Alert, ActivityIndicator,
  KeyboardAvoidingView, ScrollView, Platform,
  Image,
} from "react-native";
import { Ionicons }      from "@expo/vector-icons";
import { useRouter }     from "expo-router";

import { useAuth }       from "../../context/AuthContext";
import { useTheme }      from "../../hooks/useTheme";
import { publicRequest } from "../../lib/graphql";

// ─────────────────────────────────────────────────────────────
// GraphQL mutations — both hit the PUBLIC endpoint (/auth/)
// because the user has no tenant subdomain yet at this stage.
// ─────────────────────────────────────────────────────────────

const REQUEST_MUTATION = `
  mutation RequestRegistration($email: String!, $businessName: String!) {
    requestRegistration(email: $email, businessName: $businessName) {
      message
      email
    }
  }
`;

const VERIFY_MUTATION = `
  mutation VerifyRegistration(
    $email: String!, $pin: String!,
    $name: String!, $password: String!
  ) {
    verifyRegistration(
      email: $email, pin: $pin,
      name: $name, password: $password
    ) {
      token refreshToken userId name email
      roles permissions schemaName isNewUser
    }
  }
`;

const REGISTER_STATE_KEY = "@register_state";

// ── Icon-prefixed input used across both steps ────────────
const AuthInput = React.forwardRef(function AuthInput({ icon, colors, style, ...props }, ref) {
  return (
    <View style={[styles.inputWrap, { backgroundColor: colors.card, borderColor: colors.border }, style]}>
      <Ionicons name={icon} size={18} color={colors.tabBarInactive} style={styles.inputIcon} />
      <TextInput
        ref={ref}
        placeholderTextColor={colors.tabBarInactive}
        style={[styles.inputField, { color: colors.text }]}
        {...props}
      />
    </View>
  );
});

export default function RegisterScreen() {
  const businessNameRef = useRef(null);
  const emailRef = useRef(null);
  const nameRef = useRef(null);
  const passwordRef = useRef(null);
  // applySession is the shared session writer from AuthContext.
  // It writes token, schemaName, roles, permissions to AsyncStorage
  // and updates all context state in one call — same function used
  // by login and googleSignIn, so session handling is consistent.
  const { applySession } = useAuth();
  const { colors }       = useTheme();
  const router           = useRouter();

  // ── Step 1 fields ────────────────────────────────────────
  const [email,        setEmail]        = useState("");
  const [businessName, setBusinessName] = useState("");

  // ── Step 2 fields ────────────────────────────────────────
  const [pin,          setPin]          = useState("");
  const [adminName,    setAdminName]    = useState("");
  const [password,     setPassword]     = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [step,    setStep]    = useState(1);   // 1 | 2
  const [loading, setLoading] = useState(false);
  const [restored, setRestored] = useState(false);

  // Restore in-progress registration so leaving the app to check
  // email for the PIN doesn't lose the form (same pattern as
  // forgot-password). Password is intentionally NOT persisted.
  useEffect(() => {
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(REGISTER_STATE_KEY);
        if (raw) {
          const saved = JSON.parse(raw);
          if (saved?.email)        setEmail(saved.email);
          if (saved?.businessName) setBusinessName(saved.businessName);
          if (saved?.pin)          setPin(saved.pin);
          if (saved?.adminName)    setAdminName(saved.adminName);
          if (saved?.step === 2)   setStep(2);
        }
      } catch (e) {
        console.error("Failed to restore registration state:", e);
      } finally {
        setRestored(true);
      }
    })();
  }, []);

  // Persist state whenever it changes
  useEffect(() => {
    if (!restored) return;
    AsyncStorage.setItem(
      REGISTER_STATE_KEY,
      JSON.stringify({ step, businessName, email, pin, adminName })
    ).catch(() => {});
  }, [step, businessName, email, pin, adminName, restored]);

  const clearRegisterState = async () => {
    try { await AsyncStorage.removeItem(REGISTER_STATE_KEY); } catch {}
  };

  // ── Step 1: request PIN ──────────────────────────────────
  const handleRequestPin = async () => {
    const trimEmail    = email.trim().toLowerCase();
    const trimBusiness = businessName.trim();

    if (!trimEmail || !trimBusiness) {
      Alert.alert("Validation", "Email and business name are required.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimEmail)) {
      Alert.alert("Validation", "Please enter a valid email address.");
      return;
    }

    try {
      setLoading(true);
      await publicRequest(REQUEST_MUTATION, {
        email:        trimEmail,
        businessName: trimBusiness,
      });
      // Store the normalised email so step 2 sends the same value
      // that step 1 registered — prevents case-mismatch lookup errors.
      setEmail(trimEmail);
      setStep(2);
    } catch (err) {
      Alert.alert("Error", err?.message || "Failed to send PIN. Try again.");
    } finally {
      setLoading(false);
    }
  };

  // ── Step 2: verify PIN + create business ─────────────────
  const handleVerify = async () => {
    const trimPin  = pin.trim();
    const trimName = adminName.trim();

    if (trimPin.length !== 6 || !/^\d{6}$/.test(trimPin)) {
      Alert.alert("Validation", "Enter the 6-digit PIN from your email.");
      return;
    }
    if (!trimName) {
      Alert.alert("Validation", "Your name is required.");
      return;
    }
    if (password.length < 8) {
      Alert.alert("Validation", "Password must be at least 8 characters.");
      return;
    }

    try {
      setLoading(true);

      const data = await publicRequest(VERIFY_MUTATION, {
        email:    email,
        pin:      trimPin,
        name:     trimName,
        password,
      });

      const result = data.verifyRegistration;

      // Registration complete — clear saved state so a future
      // visit to this screen starts fresh.
      await clearRegisterState();

      // applySession handles both AsyncStorage and React state.
      // This is identical to how login.jsx handles a successful
      // login — no direct AsyncStorage calls needed here.
      await applySession(result);

      // Admin is logged in immediately after registration.
      // is_email_verified is True for all admins (they proved
      // email ownership via the PIN) so go straight to tabs.
      router.replace("/(tabs)");

    } catch (err) {
      Alert.alert(
        "Error",
        err?.message || "Verification failed. Check your PIN and try again."
      );
    } finally {
      setLoading(false);
    }
  };

  // ── Resend PIN ────────────────────────────────────────────
  // Re-calls requestRegistration with the same email + businessName.
  // The backend replaces the old PendingRegistration record,
  // invalidating the previous PIN automatically.
  const handleResend = async () => {
    try {
      setLoading(true);
      await publicRequest(REQUEST_MUTATION, {
        email:        email,
        businessName: businessName.trim(),
      });
      Alert.alert("PIN resent", "A new PIN has been sent to your email.");
    } catch (err) {
      Alert.alert("Error", err?.message || "Failed to resend.");
    } finally {
      setLoading(false);
    }
  };

  // ── UI ────────────────────────────────────────────────────
  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.background }}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      keyboardVerticalOffset={Platform.OS === "ios" ? 24 : 0}
    >
      <ScrollView
        contentContainerStyle={[styles.container, { backgroundColor: colors.background }]}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        showsVerticalScrollIndicator={false}
      >

        <Image
          source={require("../../assets/images/Bizzman_full_logo.png")}
          style={styles.logo}
          resizeMode="contain"
        />

        {/* ── Back / step navigation ── */}
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => step === 1 ? router.back() : setStep(1)}
          disabled={loading}
        >
          <Ionicons name="arrow-back-outline" size={20} color={colors.accent} />
          <Text style={[styles.backText, { color: colors.accent }]}>
            {step === 1 ? "Back to login" : "Back"}
          </Text>
        </TouchableOpacity>

        {/* ── Step indicator ── */}
        <View style={styles.stepRow}>
          {[1, 2].map((n) => (
            <React.Fragment key={n}>
              <View style={[
                styles.stepDot,
                {
                  backgroundColor: step >= n ? colors.accent : colors.border,
                },
              ]}>
                <Text style={[
                  styles.stepDotText,
                  { color: step >= n ? "#fff" : colors.tabBarInactive },
                ]}>
                  {n}
                </Text>
              </View>
              {n < 2 && (
                <View style={[
                  styles.stepLine,
                  { backgroundColor: step > n ? colors.accent : colors.border },
                ]} />
              )}
            </React.Fragment>
          ))}
          <Text style={[styles.stepLabel, { color: colors.tabBarInactive }]}>
            {step === 1 ? "Business details" : "Verify & secure"}
          </Text>
        </View>

        {/* ══ STEP 1 ══ */}
        {step === 1 ? (
          <>
            <Text style={[styles.title, { color: colors.text }]}>
              Register your business
            </Text>
            <Text style={[styles.subtitle, { color: colors.tabBarInactive }]}>
              {"We'll email you a 6-digit PIN to verify your address before creating your account."}
            </Text>

            <AuthInput
              icon="business-outline"
              colors={colors}
              ref={businessNameRef}
              placeholder="Business name"
              value={businessName}
              onChangeText={setBusinessName}
              returnKeyType="next"
              onSubmitEditing={() => emailRef.current?.focus()}
              blurOnSubmit={false}
              autoCapitalize="words"
            />

            <AuthInput
              icon="mail-outline"
              colors={colors}
              ref={emailRef}
              placeholder="Your email"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              textContentType="emailAddress"
              value={email}
              onChangeText={setEmail}
              returnKeyType="done"
              onSubmitEditing={handleRequestPin}
            />

            <TouchableOpacity
              style={[styles.button, {
                backgroundColor: loading ? colors.border : colors.accent,
              }]}
              onPress={handleRequestPin}
              disabled={loading}
            >
              {loading
                ? <ActivityIndicator color="#fff" />
                : (
                  <View style={styles.buttonInner}>
                    <Text style={styles.buttonText}>Send verification PIN</Text>
                    <Ionicons name="arrow-forward" size={18} color="#fff" />
                  </View>
                )
              }
            </TouchableOpacity>
          </>

        ) : (

        /* ══ STEP 2 ══ */
          <>
            <Text style={[styles.title, { color: colors.text }]}>
              Verify your email
            </Text>
            <Text style={[styles.subtitle, { color: colors.tabBarInactive }]}>
              Enter the PIN sent to {email}, then set your name and password.
            </Text>

            {/* PIN */}
            <View style={[styles.inputWrap, {
              backgroundColor: colors.card,
              borderColor:     colors.border,
            }]}>
              <Ionicons name="keypad-outline" size={18} color={colors.tabBarInactive} style={styles.inputIcon} />
              <TextInput
                placeholder="6-digit PIN"
                placeholderTextColor={colors.tabBarInactive}
                keyboardType="number-pad"
                maxLength={6}
                value={pin}
                onChangeText={setPin}
                returnKeyType="next"
                onSubmitEditing={() => nameRef.current?.focus()}
                blurOnSubmit={false}
                style={[styles.inputField, {
                  color:         colors.text,
                  letterSpacing: 6,
                  fontWeight:    "600",
                }]}
              />
            </View>

            {/* Your name */}
            <AuthInput
              icon="person-outline"
              colors={colors}
              ref={nameRef}
              placeholder="Your name"
              autoCapitalize="words"
              textContentType="name"
              value={adminName}
              onChangeText={setAdminName}
              returnKeyType="next"
              onSubmitEditing={() => passwordRef.current?.focus()}
              blurOnSubmit={false}
            />

            {/* Password */}
            <View style={[styles.inputWrap, {
              backgroundColor: colors.card,
              borderColor:     colors.border,
            }]}>
              <Ionicons name="lock-closed-outline" size={18} color={colors.tabBarInactive} style={styles.inputIcon} />
              <TextInput
                ref={passwordRef}
                placeholder="Create password (min 8 chars)"
                placeholderTextColor={colors.tabBarInactive}
                secureTextEntry={!showPassword}
                textContentType="newPassword"
                value={password}
                onChangeText={setPassword}
                returnKeyType="done"
                onSubmitEditing={handleVerify}
                style={[styles.inputField, { color: colors.text }]}
              />
              <TouchableOpacity
                onPress={() => setShowPassword(p => !p)}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                style={styles.eyeButton}
              >
                <Ionicons
                  name={showPassword ? "eye-off-outline" : "eye-outline"}
                  size={20}
                  color={colors.tabBarInactive}
                />
              </TouchableOpacity>
            </View>

            {/* Create business */}
            <TouchableOpacity
              style={[styles.button, {
                backgroundColor: loading ? colors.border : colors.accent,
              }]}
              onPress={handleVerify}
              disabled={loading}
            >
              {loading
                ? <ActivityIndicator color="#fff" />
                : (
                  <View style={styles.buttonInner}>
                    <Text style={styles.buttonText}>Create my business</Text>
                    <Ionicons name="rocket-outline" size={18} color="#fff" />
                  </View>
                )
              }
            </TouchableOpacity>

            {/* Resend PIN */}
            <TouchableOpacity
              style={styles.resendRow}
              onPress={handleResend}
              disabled={loading}
            >
              <Ionicons name="refresh-outline" size={15} color={colors.accent} />
              <Text style={[styles.resendText, { color: colors.accent }]}>
                Resend PIN
              </Text>
            </TouchableOpacity>
          </>
        )}

        {/* ── Footer ── */}
        <View style={styles.footerRow}>
          <Text style={[styles.footerPrompt, { color: colors.tabBarInactive }]}>
            Already have an account?
          </Text>
          <TouchableOpacity onPress={() => router.back()} disabled={loading}>
            <Text style={[styles.footerLink, { color: colors.accent }]}>
              {" "}Sign in
            </Text>
          </TouchableOpacity>
        </View>

      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flexGrow:      1,
    padding:       24,
    paddingTop:    40,
    paddingBottom: 40,
  },
  logo: {
    width:        200,
    height:       64,
    alignSelf:    "center",
    marginBottom: 20,
  },
  backButton: {
    flexDirection: "row",
    alignItems:    "center",
    gap:           6,
    marginBottom:  20,
    alignSelf:     "flex-start",
  },
  backText: {
    fontSize:   15,
    fontWeight: "600",
  },
  stepRow: {
    flexDirection: "row",
    alignItems:    "center",
    gap:           8,
    marginBottom:  24,
  },
  stepDot: {
    width:          24,
    height:         24,
    borderRadius:   12,
    alignItems:     "center",
    justifyContent: "center",
  },
  stepDotText: {
    fontSize:   12,
    fontWeight: "700",
  },
  stepLine: {
    flex:   1,
    height: 2,
    maxWidth: 40,
    borderRadius: 1,
  },
  stepLabel: {
    fontSize:   13,
    fontWeight: "600",
    marginLeft: 4,
  },
  title: {
    fontSize:     26,
    fontWeight:   "700",
    marginBottom: 8,
  },
  subtitle: {
    fontSize:     14,
    lineHeight:   20,
    marginBottom: 24,
  },
  inputWrap: {
    flexDirection:     "row",
    alignItems:        "center",
    borderWidth:       1,
    borderRadius:      12,
    paddingHorizontal: 14,
    marginBottom:      14,
    minHeight:         52,
  },
  inputIcon: {
    marginRight: 10,
  },
  inputField: {
    flex:          1,
    paddingVertical: 14,
    fontSize:      16,
  },
  eyeButton: {
    padding: 4,
  },
  button: {
    padding:        16,
    borderRadius:   12,
    alignItems:     "center",
    marginTop:      8,
    marginBottom:   8,
    minHeight:      52,
    justifyContent: "center",
  },
  buttonInner: {
    flexDirection:  "row",
    alignItems:     "center",
    justifyContent: "center",
    gap:            8,
  },
  buttonText: {
    color:      "#FFFFFF",
    fontWeight: "600",
    fontSize:   16,
  },
  resendRow: {
    flexDirection: "row",
    alignItems:    "center",
    justifyContent: "center",
    gap:           6,
    paddingVertical: 14,
  },
  resendText: {
    fontWeight: "600",
    fontSize:   15,
  },
  footerRow: {
    flexDirection:  "row",
    justifyContent: "center",
    alignItems:     "center",
    marginTop:      24,
  },
  footerPrompt: {
    fontSize: 14,
  },
  footerLink: {
    fontSize:   14,
    fontWeight: "600",
  },
});
