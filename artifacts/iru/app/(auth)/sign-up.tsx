import React, { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useSignUp } from "@clerk/expo";
import { Link, useRouter, type Href } from "expo-router";
import { Btn, Field, ui } from "@/components/ui";
import colors from "@/constants/colors";
const c = colors.light;

export default function SignUpScreen() {
  const { signUp, errors, fetchStatus } = useSignUp();
  const router = useRouter();
  const inset = useSafeAreaInsets();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [note, setNote] = useState("");
  const busy = fetchStatus === "fetching";

  async function submit() {
    setNote("");
    const { error } = await signUp.password({ emailAddress: email.trim(), password });
    if (error) return;
    await signUp.verifications.sendEmailCode();
  }
  async function verify() {
    setNote("");
    await signUp.verifications.verifyEmailCode({ code: code.trim() });
    if (signUp.status !== "complete") {
      setNote("인증을 완료하지 못했습니다. 코드를 확인하세요.");
      return;
    }
    await signUp.finalize({
      navigate: ({ session, decorateUrl }) => {
        if (session?.currentTask) {
          setNote("추가 인증이 필요합니다. 다시 시도하세요.");
          return;
        }
        const url = decorateUrl("/settings");
        if (url.startsWith("http")) window.location.href = url;
        else router.replace(url as Href);
      },
    });
  }

  const verifying =
    signUp.status === "missing_requirements" &&
    signUp.unverifiedFields.includes("email_address") &&
    signUp.missingFields.length === 0;
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ padding: 22, paddingTop: inset.top + 40, paddingBottom: inset.bottom + 30, gap: 16 }}
    >
      <Text style={ui.title}>{verifying ? "이메일 인증" : "회원가입"}</Text>
      <Text style={ui.meta}>
        {verifying ? `${email || "입력한 이메일"}로 보낸 인증 코드를 입력하세요.` : "이메일과 비밀번호로 계정을 만듭니다."}
      </Text>
      {verifying ? (
        <>
          <Field label="인증 코드" value={code} onChangeText={setCode} keyboardType="number-pad" error={errors.fields.code?.message} />
          <Btn title="확인" onPress={verify} busy={busy} disabled={!code.trim()} />
          <Btn title="코드 다시 받기" kind="quiet" onPress={() => signUp.verifications.sendEmailCode()} />
        </>
      ) : (
        <>
          <Field label="이메일" value={email} onChangeText={setEmail} keyboardType="email-address" autoComplete="email" error={errors.fields.emailAddress?.message} />
          <Field label="비밀번호" value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" error={errors.fields.password?.message} />
          <Btn title="가입하기" onPress={submit} busy={busy} disabled={!email.trim() || !password} />
        </>
      )}
      {note || errors.global?.[0]?.message ? <Text style={ui.error}>{note || errors.global?.[0]?.message}</Text> : null}
      <View style={{ flexDirection: "row", justifyContent: "center", gap: 6 }}>
        <Text style={ui.meta}>이미 계정이 있나요?</Text>
        <Link href="/sign-in"><Text style={{ color: c.lavender, fontWeight: "600" }}>로그인</Text></Link>
      </View>
      <Pressable onPress={() => router.replace("/")} accessibilityRole="button" style={{ alignItems: "center", padding: 8 }}>
        <Text style={ui.meta}>나중에 하기</Text>
      </Pressable>
      <View nativeID="clerk-captcha" />
    </ScrollView>
  );
}
