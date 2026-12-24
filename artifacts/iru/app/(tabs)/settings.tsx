import { AvatarSettings } from "@/components/floating/Floating";
import { VoiceSettings } from "@/components/VoiceSettings";
import { AgentModelSettings } from "@/components/AgentModelSettings";
import React, { useState } from "react";
import { ScrollView, Text, View, Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth, useClerk, useUser } from "@clerk/expo";
import { useRouter } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetSettingsQueryKey,
  useDeleteGeminiKey,
  useGetSettings,
} from "@workspace/api-client-react";
import { Btn, Card, ui } from "@/components/ui";
import colors from "@/constants/colors";
const c = colors.light;

const messageOf = (error: unknown, fallback: string) =>
  (error as { data?: { message?: string } })?.data?.message ?? fallback;

export default function Settings() {
  const inset = useSafeAreaInsets();
  const router = useRouter();
  const { isSignedIn, userId } = useAuth();
  const { user } = useUser();
  const { signOut } = useClerk();
  const queryClient = useQueryClient();
  const settings = useGetSettings({ query: { enabled: Boolean(isSignedIn) } });
  const remove = useDeleteGeminiKey();
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const data = settings.data;
  function publish(next: typeof data) {
    queryClient.setQueryData(getGetSettingsQueryKey(), next);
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
      contentContainerStyle={{
        padding: 22,
        paddingTop: Platform.OS === "web" ? 67 : inset.top + 18,
        paddingBottom: Math.max(inset.bottom, 24) + 24,
        gap: 18,
      }}
    >
      <Text style={ui.title}>설정</Text>

      <Card>
        <Text style={ui.label}>계정</Text>
        {isSignedIn ? (
          <>
            <Text style={{ color: c.ink, fontSize: 16 }}>
              {email || "로그인됨"}
            </Text>
            <Btn title="로그아웃" kind="quiet" onPress={onSignOut} />
          </>
        ) : (
          <>
            <Text style={ui.meta}>
              로그인하면 코드 아바타를 생성할 수 있습니다.
            </Text>
            <Btn title="로그인" onPress={() => router.push("/sign-in")} />
            <Btn
              title="회원가입"
              kind="quiet"
              onPress={() => router.push("/sign-up")}
            />
          </>
        )}
      </Card>

      {userId && <AvatarSettings />}
      {userId && <AgentModelSettings />}
      {userId ? (
        <VoiceSettings key={userId} id={userId} />
      ) : (
        <Card>
          <Text style={ui.label}>음성 모델 · OpenAI</Text>
          <Text style={ui.meta}>
            로그인하면 한국어 AI 목소리를 미리 듣고 아바타에 연결할 수 있습니다.
            합성 시 Replit 크레딧이 차감됩니다.
          </Text>
        </Card>
      )}
      <Card>
        <Text style={ui.label}>카메라와 마이크</Text>
        <Text style={ui.meta}>
          실행 화면에서 직접 켰을 때만 기기 안에서 처리합니다. 권한이 차단되면
          브라우저 또는 기기 설정에서 허용하세요.
        </Text>
      </Card>
      {data?.configured && (
        <Card>
          <Text style={ui.meta}>
            이전에 저장된 API 키는 장면 생성에 사용하지 않습니다.
          </Text>
          <Btn title="저장된 키 삭제" kind="quiet" onPress={onDelete} />
        </Card>
      )}
      {note && <Text style={ui.meta}>{note.text}</Text>}
    </ScrollView>
  );
}
