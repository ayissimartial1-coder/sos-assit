import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import * as Crypto from "expo-crypto";
import * as Linking from "expo-linking";
import * as Location from "expo-location";
import { StatusBar } from "expo-status-bar";
import {
  emergencyCategories,
  statusLabels,
  type AlertStatus,
  type EmergencyCategoryId,
} from "@sos/shared";
import { supabase } from "./src/supabase";

type RecentAlert = {
  id: string;
  category_id: EmergencyCategoryId;
  status: AlertStatus;
  created_at: string;
};

export default function App() {
  const [email, setEmail] = useState("");
  const [linkSent, setLinkSent] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [category, setCategory] = useState<EmergencyCategoryId>("general");
  const [recentAlerts, setRecentAlerts] = useState<RecentAlert[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!supabase) return;
    const client = supabase;
    let active = true;
    let handledAuthUrl: string | null = null;
    const handleAuthLink = async (url: string) => {
      if (!url.includes("/auth/callback") || handledAuthUrl === url) return;
      handledAuthUrl = url;

      try {
        const callback = new URL(url);
        const callbackError =
          callback.searchParams.get("error_description") ??
          new URLSearchParams(callback.hash.slice(1)).get("error_description");
        if (callbackError) {
          if (active) setError(callbackError);
          return;
        }

        const authCode = callback.searchParams.get("code");
        const { error: authError } = authCode
          ? await client.auth.exchangeCodeForSession(authCode)
          : { error: new Error("The sign-in link is invalid or expired. Request a new one.") };
        if (active && authError) setError(authError.message);
      } catch (authError) {
        if (active) {
          setError(authError instanceof Error ? authError.message : "Could not complete sign-in.");
        }
      }
    };

    client.auth.getSession().then(({ data, error: sessionError }) => {
      if (!active) return;
      if (sessionError) setError(sessionError.message);
      setUserId(data.session?.user.id ?? null);
    });
    const { data } = client.auth.onAuthStateChange((_event, session) => {
      setUserId(session?.user.id ?? null);
    });
    const linkSubscription = Linking.addEventListener("url", ({ url }) => {
      void handleAuthLink(url);
    });
    void Linking.getInitialURL()
      .then((url) => {
        if (url) return handleAuthLink(url);
      })
      .catch((linkError: unknown) => {
        if (active) {
          setError(linkError instanceof Error ? linkError.message : "Could not read the sign-in link.");
        }
      });
    return () => {
      active = false;
      data.subscription.unsubscribe();
      linkSubscription.remove();
    };
  }, []);

  useEffect(() => {
    if (!userId || !supabase) return;
    let active = true;
    supabase
      .from("alerts")
      .select("id, category_id, status, created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(5)
      .then(({ data, error: queryError }) => {
        if (!active) return;
        if (queryError) setError(queryError.message);
        else setRecentAlerts((data ?? []) as RecentAlert[]);
      });
    return () => {
      active = false;
    };
  }, [userId, notice]);

  async function sendSignInLink() {
    if (!supabase) return;
    setBusy(true);
    setError("");
    const { error: authError } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: {
        emailRedirectTo: Linking.createURL("auth/callback"),
      },
    });
    if (authError) setError(authError.message);
    else setLinkSent(true);
    setBusy(false);
  }

  async function signOut() {
    if (!supabase) return;
    const { error: authError } = await supabase.auth.signOut();
    if (authError) setError(authError.message);
  }

  async function activateSos() {
    if (!supabase || busy) return;
    setBusy(true);
    setError("");
    setNotice("");

    let location: Location.LocationObject | null = null;
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.granted) {
        location = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
      }
    } catch {
      location = null;
    }

    const { data, error: alertError } = await supabase.rpc("request_sos", {
      p_category_id: category,
      p_idempotency_key: Crypto.randomUUID(),
      p_latitude: location?.coords.latitude ?? null,
      p_longitude: location?.coords.longitude ?? null,
      p_accuracy_m: location?.coords.accuracy ?? null,
      p_location_captured_at: location
        ? new Date(location.timestamp).toISOString()
        : null,
    });
    if (alertError) {
      setError(`Alert not confirmed by the service: ${alertError.message}`);
    } else {
      setNotice(
        `Request received by the service. Reference: ${String(data).slice(0, 8)}. ${
          location ? "Location included." : "Location unavailable."
        } This does not confirm that a responder has acknowledged or dispatched assistance.`,
      );
    }
    setBusy(false);
  }

  if (!supabase) {
    return (
      <SafeAreaView style={styles.page}>
        <Text style={styles.title}>SOS Assist</Text>
        <Text style={styles.body}>
          Backend is not configured. Set the Supabase URL and anon key in the
          local environment before testing.
        </Text>
        <StatusBar style="dark" />
      </SafeAreaView>
    );
  }

  if (!userId) {
    return (
      <SafeAreaView style={styles.page}>
        <ScrollView contentContainerStyle={styles.auth}>
          <Text style={styles.eyebrow}>SOS ASSIST · CAMEROON PILOT FOUNDATION</Text>
          <Text style={styles.title}>Your safety matters.</Text>
          <Text style={styles.body}>
            Sign in with an email verification code. This early MVP is not
            connected to emergency dispatch.
          </Text>
          <TextInput
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            onChangeText={setEmail}
            placeholder="Email address"
            style={styles.input}
            value={email}
          />
          {linkSent && (
            <Text style={styles.body}>
              Check your inbox and open the sign-in link on this phone. It should
              return you to SOS Assist. Check Spam/Junk if it is missing.
            </Text>
          )}
          <ActionButton
            disabled={busy || !email.trim()}
            label={busy ? "Please wait..." : linkSent ? "Resend sign-in link" : "Email me a sign-in link"}
            onPress={sendSignInLink}
          />
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <StatusBar style="dark" />
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.page}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.topbar}>
          <View>
            <Text style={styles.eyebrow}>SOS ASSIST</Text>
            <Text style={styles.heading}>Emergency help</Text>
          </View>
          <TouchableOpacity onPress={signOut} accessibilityRole="button">
            <Text style={styles.link}>Sign out</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.noticeCard}>
          <Text style={styles.noticeTitle}>Early MVP · not an emergency service</Text>
          <Text style={styles.bodySmall}>
            Alerts are recorded in the configured test backend. No responder
            network or SMS notification is connected.
          </Text>
        </View>

        <Text style={styles.sectionTitle}>Choose a category (optional)</Text>
        <View style={styles.categories}>
          {emergencyCategories.map((item) => (
            <TouchableOpacity
              accessibilityRole="radio"
              accessibilityState={{ selected: category === item.id }}
              key={item.id}
              onPress={() => setCategory(item.id)}
              style={[
                styles.category,
                category === item.id && styles.categorySelected,
              ]}
            >
              <Text
                style={[
                  styles.categoryText,
                  category === item.id && styles.categoryTextSelected,
                ]}
              >
                {item.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <TouchableOpacity
          accessibilityLabel="Send emergency request"
          accessibilityRole="button"
          disabled={busy}
          onPress={activateSos}
          style={[styles.sosButton, busy && styles.disabled]}
        >
          {busy ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <>
              <Text style={styles.sosTitle}>SOS</Text>
              <Text style={styles.sosCaption}>Send emergency request</Text>
            </>
          )}
        </TouchableOpacity>
        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        {notice ? <Text accessibilityRole="alert" style={styles.success}>{notice}</Text> : null}

        <Text style={styles.sectionTitle}>Recent requests</Text>
        {recentAlerts.length ? (
          recentAlerts.map((alert) => (
            <View key={alert.id} style={styles.alertRow}>
              <View style={styles.alertText}>
                <Text style={styles.alertCategory}>
                  {emergencyCategories.find((item) => item.id === alert.category_id)?.label ??
                    alert.category_id}
                </Text>
                <Text style={styles.bodySmall}>
                  {new Date(alert.created_at).toLocaleString()}
                </Text>
              </View>
              <Text style={styles.status}>{statusLabels[alert.status]}</Text>
            </View>
          ))
        ) : (
          <Text style={styles.body}>No previous requests.</Text>
        )}
        <StatusBar style="dark" />
      </ScrollView>
    </SafeAreaView>
  );
}

function ActionButton({
  label,
  onPress,
  disabled,
}: {
  label: string;
  onPress: () => void;
  disabled: boolean;
}) {
  return (
    <TouchableOpacity
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={[styles.actionButton, disabled && styles.disabled]}
    >
      <Text style={styles.actionButtonText}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  page: { backgroundColor: "#f6f7f9", flex: 1 },
  auth: { flexGrow: 1, justifyContent: "center", padding: 24 },
  content: { padding: 22, paddingBottom: 42 },
  topbar: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", marginBottom: 20 },
  eyebrow: { color: "#56616f", fontSize: 12, fontWeight: "700", letterSpacing: 1.1 },
  title: { color: "#17212b", fontSize: 34, fontWeight: "800", marginTop: 16 },
  heading: { color: "#17212b", fontSize: 26, fontWeight: "800", marginTop: 5 },
  body: { color: "#56616f", fontSize: 16, lineHeight: 23, marginTop: 12 },
  bodySmall: { color: "#56616f", fontSize: 13, lineHeight: 19, marginTop: 6 },
  input: { backgroundColor: "#fff", borderColor: "#d8dee5", borderRadius: 10, borderWidth: 1, fontSize: 16, marginTop: 16, padding: 14 },
  actionButton: { alignItems: "center", backgroundColor: "#173e64", borderRadius: 10, marginTop: 16, padding: 15 },
  actionButtonText: { color: "#fff", fontSize: 16, fontWeight: "700" },
  noticeCard: { backgroundColor: "#fff4df", borderColor: "#f1d59f", borderRadius: 12, borderWidth: 1, padding: 15 },
  noticeTitle: { color: "#744b00", fontSize: 14, fontWeight: "800" },
  sectionTitle: { color: "#17212b", fontSize: 17, fontWeight: "700", marginBottom: 12, marginTop: 24 },
  categories: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  category: { backgroundColor: "#fff", borderColor: "#d8dee5", borderRadius: 20, borderWidth: 1, paddingHorizontal: 13, paddingVertical: 9 },
  categorySelected: { backgroundColor: "#173e64", borderColor: "#173e64" },
  categoryText: { color: "#344252", fontSize: 13 },
  categoryTextSelected: { color: "#fff", fontWeight: "700" },
  sosButton: { alignItems: "center", alignSelf: "center", backgroundColor: "#bd2634", borderRadius: 100, height: 190, justifyContent: "center", marginVertical: 26, width: 190 },
  sosTitle: { color: "#fff", fontSize: 42, fontWeight: "900", letterSpacing: 2 },
  sosCaption: { color: "#fff", fontSize: 13, marginTop: 4 },
  disabled: { opacity: 0.55 },
  error: { color: "#a51e2d", fontSize: 14, lineHeight: 20, marginTop: 12 },
  success: { backgroundColor: "#eaf6ed", borderRadius: 9, color: "#175c2c", fontSize: 14, lineHeight: 20, marginTop: 12, padding: 12 },
  link: { color: "#173e64", fontSize: 14, fontWeight: "700" },
  alertRow: { alignItems: "flex-start", backgroundColor: "#fff", borderColor: "#e2e6eb", borderRadius: 10, borderWidth: 1, flexDirection: "row", justifyContent: "space-between", marginBottom: 8, padding: 13 },
  alertText: { flex: 1, paddingRight: 8 },
  alertCategory: { color: "#17212b", fontSize: 14, fontWeight: "700" },
  status: { color: "#345f48", fontSize: 12, fontWeight: "700", maxWidth: 135, textAlign: "right" },
});
