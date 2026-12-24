import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View, Platform, Linking } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth, useClerk, useUser } from "@clerk/expo";
import { useRouter } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetSettingsQueryKey,
  useDeleteGeminiKey,
  useGetSettings,
  useSaveSettings,
  useTestGeminiKey,
} from "@workspace/api-client-react";
import { Btn, Card, Field, ui } from "@/components/ui";
import colors from "@/constants/colors";
const c = colors.light;

const messageOf = (error: unknown, fallback: string) =>
  (error as { data?: { message?: string } })?.data?.message ?? fallback;

export default function Settings() {
  const inset = useSafeAreaInsets();
  const router = useRouter();
  const { isSignedIn } = useAuth();
  const { user } = useUser();
  const { signOut } = useClerk();
  const queryClient = useQueryClient();
  const settings = useGetSettings({ query: { enabled: Boolean(isSignedIn) } });
  const save = useSaveSettings();
  const remove = useDeleteGeminiKey();
  const test = useTestGeminiKey();
  const [key, setKey] = useState("");
  const [model, setModel] = useState("");
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const data = settings.data;

  useEffect(() => {
    if (data) setModel(data.model);
  }, [data?.model]);

  const publish = (next: typeof data) => queryClient.setQueryData(getGetSettingsQueryKey(), next);

  async function onSave() {
    setNote(null);
    try {
      const next = await save.mutateAsync({ data: { model, ...(key.trim() ? { geminiKey: key.trim() } : {}) } });
      publish(next);
      setKey("");
      setNote({ ok: true, text: key.trim() ? "키를 확인하고 저장했습니다." : "모델을 저장했습니다." });
    } catch (error) {
      setNote({ ok: false, text: messageOf(error, "저장하지 못했습니다. 잠시 후 다시 시도하세요.") });
    }
  }
  async function onTest() {
    setNote(null);
    try {
      const r = await test.mutateAsync();
      setNote({ ok: r.ok, text: r.message });
    } catch (error) {
      setNote({ ok: false, text: messageOf(error, "연결을 확인하지 못했습니다.") });
    }
  }
  async function onDelete() {
    setNote(null);
    try {
      publish(await remove.mutateAsync());
      setNote({ ok: true, text: "저장된 키를 삭제했습니다." });
    } catch (error) {
      setNote({ ok: false, text: messageOf(error, "삭제하지 못했습니다.") });
    }
  }
  async function onSignOut() {
    queryClient.clear();
    await signOut();
  }

  const email = user?.primaryEmailAddress?.emailAddress ?? "";
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      style={{ backgroundColor: c.night }}
      contentContainerStyle={{ padding: 22, paddingTop: inset.top + 18, paddingBottom: Math.max(inset.bottom, 24) + 24, gap: 18 }}
    >
      <Text style={ui.title}>설정</Text>

      <Card>
        <Text style={ui.label}>계정</Text>
        {isSignedIn ? (
          <>
            <Text style={{ color: c.ink, fontSize: 16 }}>{email || "로그인됨"}</Text>
            <Btn title="로그아웃" kind="quiet" onPress={onSignOut} />
          </>
        ) : (
          <>
            <Text style={ui.meta}>로그인하면 코드 복원을 사용할 수 있습니다. Gemini 키는 AI 모드에만 필요합니다.</Text>
            <Btn title="로그인" onPress={() => router.push("/sign-in")} />
            <Btn title="회원가입" kind="quiet" onPress={() => router.push("/sign-up")} />
          </>
        )}
      </Card>

      {isSignedIn ? (
        <Card>
          <Text style={ui.label}>AI 모드 전용 · Gemini</Text>
          <Text style={ui.meta}>
            캐릭터 파츠를 새로 그릴 때 내 Gemini API 키를 사용합니다. 키는 서버에 암호화되어 저장되며 화면에는 일부만 표시됩니다. 생성 비용은 내 Google 계정에 청구됩니다.
          </Text>
          {settings.isLoading ? (
            <Text style={ui.meta}>설정을 불러오는 중…</Text>
          ) : settings.isError ? (
            <Text style={ui.error}>설정을 불러오지 못했습니다. 잠시 후 다시 시도하세요.</Text>
          ) : null}
          {data ? (
            <>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: data.configured ? c.accent2 : c.alert }} />
                <Text style={{ color: c.ink, fontSize: 14 }}>
                  {data.configured ? `키 등록됨 · ${data.keyHint}` : "키가 아직 등록되지 않았습니다"}
                </Text>
              </View>
              <Field
                label={data.configured ? "새 API 키 (바꿀 때만 입력)" : "Gemini API 키"}
                value={key}
                onChangeText={setKey}
                secureTextEntry
                placeholder="AIza…"
                autoComplete="off"
              />
              <Pressable accessibilityRole="link" onPress={() => Linking.openURL("https://aistudio.google.com/apikey")}>
                <Text style={{ color: c.lavender, fontSize: 13 }}>Google AI Studio에서 키 발급받기</Text>
              </Pressable>
              <Text style={ui.label}>파츠 복원·정밀 채색 모델</Text>
              <Text style={ui.meta}>설계에는 사용 가능한 Gemini 이미지 분석 모델을 자동 선택합니다. 아래 모델은 AI 복원과 추가 채색에만 사용합니다. 코드 복원에는 사용하지 않습니다.</Text>
              <View style={{ gap: 8 }}>
                {data.models.map((m) => (
                  <Pressable
                    key={m.id}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: model === m.id }}
                    onPress={() => setModel(m.id)}
                    style={{
                      padding: 14,
                      borderRadius: 14,
                      borderWidth: 1,
                      borderColor: model === m.id ? c.lavender : c.line,
                      backgroundColor: model === m.id ? c.glow : c.surface,
                    }}
                  >
                    <Text style={{ color: c.ink, fontWeight: "600" }}>{m.label}</Text>
                    <Text style={[ui.meta, { fontSize: 12 }]}>{m.id}</Text>
                  </Pressable>
                ))}
              </View>
              {note ? <Text style={note.ok ? { color: c.accent2, fontSize: 14 } : ui.error}>{note.text}</Text> : null}
              <Btn title="저장" onPress={onSave} busy={save.isPending} disabled={!key.trim() && model === data.model} />
              {data.configured ? (
                <>
                  <Btn title="연결 테스트" kind="quiet" onPress={onTest} busy={test.isPending} />
                  <Btn title="저장된 키 삭제" kind="danger" onPress={onDelete} busy={remove.isPending} />
                </>
              ) : null}
            </>
          ) : null}
        </Card>
      ) : null}
    </ScrollView>
  );
}
