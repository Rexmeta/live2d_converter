import React from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from "react-native";
import colors from "@/constants/colors";

const c = colors.light;

export function Field({ label, error, ...props }: TextInputProps & { label: string; error?: string }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={s.label}>{label}</Text>
      <TextInput
        placeholderTextColor={c.soft}
        autoCapitalize="none"
        autoCorrect={false}
        {...props}
        style={[s.input, props.style]}
      />
      {error ? <Text style={s.error}>{error}</Text> : null}
    </View>
  );
}

export function Btn({
  title,
  onPress,
  busy,
  disabled,
  testID,
  kind = "primary",
}: {
  title: string;
  onPress: () => void;
  busy?: boolean;
  disabled?: boolean;
  testID?: string;
  kind?: "primary" | "quiet" | "danger";
}) {
  const off = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      testID={testID}
      onPress={onPress}
      disabled={off}
      style={({ pressed }) => [
        s.btn,
        kind === "primary" && { backgroundColor: c.lavender },
        kind === "quiet" && { backgroundColor: c.surface, borderWidth: 1, borderColor: c.line },
        kind === "danger" && { backgroundColor: c.surface, borderWidth: 1, borderColor: c.alert },
        off && { opacity: 0.5 },
        pressed && { opacity: 0.8 },
      ]}
    >
      {busy ? (
        <ActivityIndicator color={kind === "primary" ? c.night : c.ink} />
      ) : (
        <Text
          style={[
            s.btnText,
            { color: kind === "primary" ? c.night : kind === "danger" ? c.alert : c.ink },
          ]}
        >
          {title}
        </Text>
      )}
    </Pressable>
  );
}

export function Card({ children }: { children: React.ReactNode }) {
  return <View style={s.card}>{children}</View>;
}

const s = StyleSheet.create({
  label: { color: c.ink, fontSize: 15, fontWeight: "600" },
  input: {
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: c.line,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
    color: c.ink,
    fontSize: 16,
  },
  error: { color: c.alert, fontSize: 13 },
  btn: {
    minHeight: 50,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 18,
  },
  btnText: { fontSize: 16, fontWeight: "700" },
  card: {
    backgroundColor: c.base,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: c.glow,
    padding: 18,
    gap: 14,
  },
  title: { color: c.ink, fontSize: 24, fontWeight: "700", letterSpacing: -0.9 },
  meta: { color: c.soft, fontSize: 13, lineHeight: 20 },
});

export const ui = s;
