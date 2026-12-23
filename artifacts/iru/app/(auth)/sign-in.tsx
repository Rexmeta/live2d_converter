import React, { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useSignIn } from "@clerk/expo";
import { Link, useRouter, type Href } from "expo-router";
import { Btn, Field, ui } from "@/components/ui";
import colors from "@/constants/colors";
const c = colors.light;

export default function SignInScreen() {
  const { signIn, errors, fetchStatus } = useSignIn();
  const router = useRouter();
  const inset = useSafeAreaInsets();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [note, setNote] = useState("");
  const busy = fetchStatus === "fetching";

  const finish = () =>
    signIn.finalize({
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

  async function submit() {
    setNote("");
    const { error } = await signIn.password({ emailAddress: email.trim(), password });
    if (error) return;
    if (signIn.status === "complete") await finish();
    else if (signIn.status === "needs_client_trust") await signIn.mfa.sendEmailCode();
    else setNote("로그인을 완료하지 못했습니다. 다시 시도하세요.");
  }
  async function verify() {
    setNote("");
    await signIn.mfa.verifyEmailCode({ code: code.trim() });
    if (signIn.status === "complete") await finish();
  }

  const trust = signIn.status === "needs_client_trust";
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ padding: 22, paddingTop: inset.top + 40, paddingBottom: inset.bottom + 30, gap: 16 }}
    >
      <Text style={ui.title}>{trust ? "이메일 인증" : "로그인"}</Text>
      <Text style={ui.meta}>
        {trust ? "이메일로 보낸 인증 코드를 입력하세요." : "이루 스튜디오 계정으로 로그인하면 Gemini API 키를 안전하게 저장할 수 있습니다."}
      </Text>
      {trust ? (
        <>
          <Field label="인증 코드" value={code} onChangeText={setCode} keyboardType="number-pad" error={errors.fields.code?.message} />
          <Btn title="확인" onPress={verify} busy={busy} disabled={!code.trim()} />
          <Btn title="코드 다시 받기" kind="quiet" onPress={() => signIn.mfa.sendEmailCode()} />
          <Btn title="처음부터 다시" kind="quiet" onPress={() => signIn.reset()} />
        </>
      ) : (
        <>
          <Field label="이메일" value={email} onChangeText={setEmail} keyboardType="email-address" autoComplete="email" error={errors.fields.identifier?.message} />
          <Field label="비밀번호" value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" error={errors.fields.password?.message} />
          <Btn title="로그인" onPress={submit} busy={busy} disabled={!email.trim() || !password} />
        </>
      )}
      {note || errors.global?.[0]?.message ? <Text style={ui.error}>{note || errors.global?.[0]?.message}</Text> : null}
      <View style={{ flexDirection: "row", justifyContent: "center", gap: 6 }}>
        <Text style={ui.meta}>계정이 없나요?</Text>
        <Link href="/sign-up"><Text style={{ color: c.lavender, fontWeight: "600" }}>회원가입</Text></Link>
      </View>
      <Pressable onPress={() => router.replace("/")} accessibilityRole="button" style={{ alignItems: "center", padding: 8 }}>
        <Text style={ui.meta}>나중에 하기</Text>
      </Pressable>
    </ScrollView>
  );
}
