import React, { useEffect, useRef, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useAuth } from "../../context/AuthContext";
import { useTheme } from "../../hooks/useTheme";

const RESET_STATE_KEY = "@forgot_password_state";

export default function ForgotPasswordScreen() {
  const passwordRef = useRef(null);
  const confirmationRef = useRef(null);
  const { requestPasswordReset, resetPassword } = useAuth();
  const { colors } = useTheme();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [pin, setPin] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [stage, setStage] = useState("email");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [restored, setRestored] = useState(false);
  const [businessChoices, setBusinessChoices] = useState([]);
  const [showChoiceModal, setShowChoiceModal] = useState(false);

  // Restore in-progress reset state so leaving the app (e.g. to check
  // email for the PIN) doesn't lose the form.
  useEffect(() => {
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(RESET_STATE_KEY);
        if (raw) {
          const saved = JSON.parse(raw);
          if (saved?.email) setEmail(saved.email);
          if (saved?.stage === "reset" || saved?.stage === "email") setStage(saved.stage);
        }
      } catch (e) {
        console.error("Failed to restore password reset state:", e);
      } finally {
        setRestored(true);
      }
    })();
  }, []);

  // Persist state whenever it changes
  useEffect(() => {
    if (!restored) return;
    AsyncStorage.setItem(
      RESET_STATE_KEY,
      JSON.stringify({ email, stage })
    ).catch(() => {});
  }, [email, stage, restored]);

  const clearResetState = async () => {
    try { await AsyncStorage.removeItem(RESET_STATE_KEY); } catch {}
  };

  const requestPin = async () => {
    const normalizedEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setError("Enter a valid email address.");
      return;
    }
    setBusy(true); setError("");
    try {
      const result = await requestPasswordReset(normalizedEmail);
      setEmail(normalizedEmail);
      setMessage(result?.message || "If an account exists for this email, a reset PIN has been sent.");
      setStage("reset");
    } catch (err) {
      setError(err?.message || "Could not request a reset PIN. Please try again.");
    } finally { setBusy(false); }
  };

  const submitReset = async () => {
    const normalizedPin = pin.trim();
    if (!/^\d{6}$/.test(normalizedPin)) { setError("Enter the six-digit PIN from your email."); return; }
    if (password.length < 8) { setError("Your password must be at least 8 characters."); return; }
    if (password !== confirmation) { setError("The passwords do not match."); return; }
    setBusy(true); setError("");
    try {
      const result = await resetPassword(email, normalizedPin, password);
      if (result?.requiresChoice) {
        setBusinessChoices(result.choices || []);
        setShowChoiceModal(true);
        return;
      }
      await clearResetState();
      // RouteGuard observes the session and takes the user through the normal PIN setup/unlock flow.
    } catch (err) {
      setError(err?.message || "Could not reset your password. Check the PIN or request a new one.");
    } finally { setBusy(false); }
  };

  const handleChooseBusiness = async (schemaName) => {
    setShowChoiceModal(false);
    setBusy(true); setError("");
    try {
      const result = await resetPassword(email, pin.trim(), password, schemaName);
      if (result?.requiresChoice) {
        setBusinessChoices(result.choices || []);
        setShowChoiceModal(true);
        return;
      }
      await clearResetState();
      // RouteGuard handles navigation from here.
    } catch (err) {
      setError(err?.message || "Could not reset your password. Check the PIN or request a new one.");
    } finally { setBusy(false); }
  };

  // Icon-prefixed input matching the register screen style
  const Field = ({ icon, children, style }) => (
    <View style={[styles.inputWrap, { backgroundColor: colors.card, borderColor: colors.border }, style]}>
      <Ionicons name={icon} size={18} color={colors.tabBarInactive} style={styles.inputIcon} />
      {children}
    </View>
  );

  const PasswordField = ({ inputRef, value, onChangeText, show, onToggle, placeholder, onSubmitEditing }) => (
    <Field icon="lock-closed-outline">
      <TextInput
        ref={inputRef}
        style={[styles.inputField, { color: colors.text }]}
        value={value}
        onChangeText={onChangeText}
        secureTextEntry={!show}
        textContentType="newPassword"
        placeholder={placeholder}
        placeholderTextColor={colors.tabBarInactive}
        editable={!busy}
        returnKeyType="done"
        onSubmitEditing={onSubmitEditing}
      />
      <TouchableOpacity onPress={onToggle} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} style={styles.eyeButton}>
        <Ionicons name={show ? "eye-off-outline" : "eye-outline"} size={20} color={colors.tabBarInactive} />
      </TouchableOpacity>
    </Field>
  );

  const step = stage === "email" ? 1 : 2;

  return (
    <KeyboardAvoidingView style={[styles.root, { backgroundColor: colors.background }]} behavior={Platform.OS === "ios" ? "padding" : "height"} keyboardVerticalOffset={Platform.OS === "ios" ? 24 : 0}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets showsVerticalScrollIndicator={false}>
        <Image
          source={require("../../assets/images/Bizzman_full_logo.png")}
          style={styles.logo}
          resizeMode="contain"
        />

        <TouchableOpacity style={styles.back} onPress={async () => {
          if (stage === "reset") { setStage("email"); setError(""); }
          else { await clearResetState(); router.back(); }
        }}>
          <Ionicons name="arrow-back-outline" size={20} color={colors.accent} />
          <Text style={[styles.backText, { color: colors.accent }]}>{stage === "reset" ? "Change email" : "Back to sign in"}</Text>
        </TouchableOpacity>

        {/* Step indicator */}
        <View style={styles.stepRow}>
          {[1, 2].map((n) => (
            <React.Fragment key={n}>
              <View style={[styles.stepDot, { backgroundColor: step >= n ? colors.accent : colors.border }]}>
                <Text style={[styles.stepDotText, { color: step >= n ? "#fff" : colors.tabBarInactive }]}>{n}</Text>
              </View>
              {n < 2 && <View style={[styles.stepLine, { backgroundColor: step > n ? colors.accent : colors.border }]} />}
            </React.Fragment>
          ))}
          <Text style={[styles.stepLabel, { color: colors.tabBarInactive }]}>
            {stage === "email" ? "Your email" : "New password"}
          </Text>
        </View>

        <Text style={[styles.title, { color: colors.text }]}>{stage === "email" ? "Forgot password?" : "Reset your password"}</Text>
        <Text style={[styles.subtitle, { color: colors.tabBarInactive }]}>{stage === "email" ? "Enter your account email and we'll send a reset PIN." : `Enter the six-digit PIN sent to ${email}. It expires after 15 minutes.`}</Text>

        {stage === "email" ? (
          <Field icon="mail-outline">
            <TextInput
              style={[styles.inputField, { color: colors.text }]}
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              textContentType="emailAddress"
              placeholder="you@example.com"
              placeholderTextColor={colors.tabBarInactive}
              editable={!busy}
              returnKeyType="done"
              onSubmitEditing={requestPin}
            />
          </Field>
        ) : (
          <>
            {!!message && (
              <View style={[styles.noticeWrap, { backgroundColor: `${colors.accent}18` }]}>
                <Ionicons name="mail-open-outline" size={16} color={colors.accent} />
                <Text style={[styles.notice, { color: colors.accent }]}>{message}</Text>
              </View>
            )}
            <Field icon="keypad-outline">
              <TextInput
                style={[styles.inputField, { color: colors.text, letterSpacing: 6, fontWeight: "600" }]}
                value={pin}
                onChangeText={v => setPin(v.replace(/\D/g, "").slice(0, 6))}
                keyboardType="number-pad"
                maxLength={6}
                placeholder="123456"
                placeholderTextColor={colors.tabBarInactive}
                editable={!busy}
                returnKeyType="next"
                onSubmitEditing={() => passwordRef.current?.focus()}
                blurOnSubmit={false}
              />
            </Field>
            <PasswordField
              inputRef={passwordRef}
              value={password}
              onChangeText={setPassword}
              show={showPassword}
              onToggle={() => setShowPassword((p) => !p)}
              placeholder="New password (min 8 chars)"
              onSubmitEditing={() => confirmationRef.current?.focus()}
            />
            <PasswordField
              inputRef={confirmationRef}
              value={confirmation}
              onChangeText={setConfirmation}
              show={showConfirmation}
              onToggle={() => setShowConfirmation((p) => !p)}
              placeholder="Confirm new password"
              onSubmitEditing={submitReset}
            />
          </>
        )}

        {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}

        <TouchableOpacity disabled={busy} onPress={stage === "email" ? requestPin : submitReset} style={[styles.button, { backgroundColor: busy ? colors.border : colors.accent }]}>
          {busy ? <ActivityIndicator color="#fff" /> : (
            <View style={styles.buttonInner}>
              <Text style={styles.buttonText}>{stage === "email" ? "Send reset PIN" : "Reset password"}</Text>
              <Ionicons name={stage === "email" ? "send-outline" : "checkmark-circle-outline"} size={18} color="#fff" />
            </View>
          )}
        </TouchableOpacity>

        {stage === "reset" && (
          <TouchableOpacity disabled={busy} onPress={requestPin} style={styles.resend}>
            <Ionicons name="refresh-outline" size={15} color={colors.accent} />
            <Text style={[styles.resendText, { color: colors.accent }]}>Send a new PIN</Text>
          </TouchableOpacity>
        )}
      </ScrollView>

      <Modal
        visible={showChoiceModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowChoiceModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: colors.card }]}>
            <Text style={[styles.modalTitle, { color: colors.text }]}>
              Which business?
            </Text>
            <Text style={[styles.modalSubtitle, { color: colors.tabBarInactive }]}>
              This email is used in more than one business. Choose which password to reset.
            </Text>

            {businessChoices.map((choice) => (
              <TouchableOpacity
                key={choice.schemaName}
                style={[styles.choiceButton, { borderColor: colors.border }]}
                onPress={() => handleChooseBusiness(choice.schemaName)}
                disabled={busy}
              >
                <Text style={[styles.choiceText, { color: colors.text }]}>
                  {choice.businessName}
                </Text>
                <Ionicons name="chevron-forward" size={18} color={colors.tabBarInactive} />
              </TouchableOpacity>
            ))}

            <TouchableOpacity
              style={styles.modalCancel}
              onPress={() => setShowChoiceModal(false)}
              disabled={busy}
            >
              <Text style={[styles.modalCancelText, { color: colors.tabBarInactive }]}>
                Cancel
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { flexGrow: 1, padding: 24, paddingTop: 40, paddingBottom: 40 },
  logo: { width: 200, height: 64, alignSelf: "center", marginBottom: 20 },
  back: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 20, alignSelf: "flex-start" },
  backText: { fontSize: 15, fontWeight: "600" },
  stepRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 24 },
  stepDot: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  stepDotText: { fontSize: 12, fontWeight: "700" },
  stepLine: { flex: 1, height: 2, maxWidth: 40, borderRadius: 1 },
  stepLabel: { fontSize: 13, fontWeight: "600", marginLeft: 4 },
  title: { fontSize: 26, fontWeight: "700", marginBottom: 8 },
  subtitle: { fontSize: 14, lineHeight: 20, marginBottom: 24 },
  inputWrap: { flexDirection: "row", alignItems: "center", borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, marginBottom: 14, minHeight: 52 },
  inputIcon: { marginRight: 10 },
  inputField: { flex: 1, paddingVertical: 14, fontSize: 16 },
  eyeButton: { padding: 4 },
  noticeWrap: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 10, padding: 12, marginBottom: 14 },
  notice: { flex: 1, fontSize: 14, lineHeight: 20 },
  error: { color: "#D64545", marginTop: 14, lineHeight: 20, fontSize: 14 },
  button: { minHeight: 52, borderRadius: 12, alignItems: "center", justifyContent: "center", marginTop: 8 },
  buttonInner: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  buttonText: { color: "#fff", fontSize: 16, fontWeight: "600" },
  resend: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: 14 },
  resendText: { fontSize: 15, fontWeight: "600" },
  modalOverlay: {
    flex:            1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent:  "center",
    alignItems:      "center",
    padding:         24,
  },
  modalCard: {
    width:        "100%",
    borderRadius: 14,
    padding:      20,
  },
  modalTitle: {
    fontSize:     20,
    fontWeight:   "700",
    marginBottom: 6,
  },
  modalSubtitle: {
    fontSize:     14,
    lineHeight:   19,
    marginBottom: 18,
  },
  choiceButton: {
    flexDirection:     "row",
    alignItems:        "center",
    justifyContent:    "space-between",
    paddingVertical:   14,
    paddingHorizontal: 4,
    borderBottomWidth: 1,
  },
  choiceText: {
    fontSize:   16,
    fontWeight: "500",
  },
  modalCancel: {
    alignItems: "center",
    paddingTop: 16,
  },
  modalCancelText: {
    fontSize: 15,
  },
});
