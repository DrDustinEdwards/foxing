import { useState } from "react";
import { View, Text, Linking } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { Title } from "@/components/ui/title";
import { Screen } from "@/components/ui/screen";
import { Button } from "@/components/ui/button";
import { Line, Problem, TextField } from "@/components/ui/form-parts";
import { authClient } from "@/lib/api";
import { webPage } from "@/lib/web-url";
import { SIGN_IN_EXPIRES_IN_WORDS } from "@dustinedwards/site-runtime/sign-in-link";

type Busy = "send" | "verify" | "google" | "apple" | null;

export default function Login() {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const emailReady = email.includes("@");
  const codeReady = code.length === 6;

  async function attempt(
    kind: Busy,
    call: () => Promise<{ error: { message?: string } | null }>,
    fallback: string,
  ) {
    setBusy(kind);
    setError(null);
    try {
      const { error } = await call();
      if (error) setError(error.message ?? fallback);
      return !error;
    } catch {
      setError(`${fallback} Check your connection and try again.`);
      return false;
    } finally {
      setBusy(null);
    }
  }

  // The keyboard's own key sends the form as its button does.
  async function sendCode() {
    if (busy || !emailReady) return;
    const address = email.trim();
    const ok = await attempt(
      "send",
      () => authClient.emailOtp.sendVerificationOtp({ email: address, type: "sign-in" }),
      "Could not send a code.",
    );
    if (ok) {
      setSentTo(address);
      setCode("");
    }
  }

  const verify = () =>
    !busy &&
    codeReady &&
    sentTo &&
    attempt(
      "verify",
      () => authClient.signIn.emailOtp({ email: sentTo, otp: code.trim() }),
      "That code did not work.",
    );

  const social = (provider: "google" | "apple") =>
    attempt(
      provider,
      () => authClient.signIn.social({ provider, callbackURL: "/" }),
      "Sign in was not completed.",
    );

  return (
    <Screen>
      <KeyboardAwareScrollView
        contentContainerStyle={{ flexGrow: 1, justifyContent: "center", paddingHorizontal: 32 }}
        keyboardShouldPersistTaps="handled"
        bottomOffset={24}
      >
        <View className="mb-10" style={{ gap: 12 }}>
          <Text className="font-wordmark text-2xl text-text-primary-light dark:text-text-primary-dark">
            Foxing
          </Text>
          <Title size={56}>Just finish the foxing book.</Title>
        </View>

        <View className="gap-4">
          <Button
            wide
            quiet
            label="Continue with Apple"
            disabled={busy !== null}
            busy={busy === "apple"}
            onPress={() => void social("apple")}
          />
          <Button
            wide
            quiet
            label="Continue with Google"
            disabled={busy !== null}
            busy={busy === "google"}
            onPress={() => void social("google")}
          />

          <Text className="font-ui text-center text-text-secondary-light dark:text-text-secondary-dark">
            or use your email
          </Text>

          {sentTo ? (
            <>
              <Line style={{ textAlign: "center" }}>
                We sent a six-digit code to {sentTo}. It works for {SIGN_IN_EXPIRES_IN_WORDS}.
              </Line>
              <TextField
                label="Six-digit code"
                value={code}
                onChangeText={(v) => setCode(v.replace(/\D/g, "").slice(0, 6))}
                keyboardType="number-pad"
                autoComplete="one-time-code"
                textContentType="oneTimeCode"
                onSubmitEditing={() => void verify()}
              />
              <Button
                wide
                label="Sign in"
                disabled={busy !== null || !codeReady}
                busy={busy === "verify"}
                onPress={() => void verify()}
              />
              <View className="flex-row" style={{ gap: 8 }}>
                <Button
                  quiet
                  grow
                  label="Send the code again"
                  disabled={busy !== null}
                  busy={busy === "send"}
                  onPress={() => void sendCode()}
                />
                <Button
                  quiet
                  grow
                  label="Use a different email"
                  disabled={busy !== null}
                  onPress={() => {
                    setSentTo(null);
                    setError(null);
                  }}
                />
              </View>
            </>
          ) : (
            <>
              <TextField
                label="Email"
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                autoComplete="email"
                keyboardType="email-address"
                returnKeyType="send"
                onSubmitEditing={() => void sendCode()}
              />
              <Button
                wide
                label="Email me a code"
                disabled={busy !== null || !emailReady}
                busy={busy === "send"}
                onPress={() => void sendCode()}
              />
            </>
          )}

          <Problem error={error} />
          <Text className="font-ui text-xs text-center text-text-secondary-light dark:text-text-secondary-dark">
            By continuing you agree to the{" "}
            <Text
              accessibilityRole="link"
              className="underline"
              onPress={() => void Linking.openURL(webPage("terms"))}
            >
              Terms
            </Text>{" "}
            and{" "}
            <Text
              accessibilityRole="link"
              className="underline"
              onPress={() => void Linking.openURL(webPage("privacy"))}
            >
              Privacy Policy
            </Text>
            .
          </Text>
        </View>
      </KeyboardAwareScrollView>
    </Screen>
  );
}
