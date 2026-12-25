import React, { useState } from "react";
import { StyleSheet, Text, TextInput } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetSettingsQueryKey,
  useDeleteGeminiKey,
  useGetSettings,
  useSaveGeminiKey,
} from "@workspace/api-client-react";
import { Btn, Card, ui } from "./ui";
import colors from "@/constants/colors";

const c = colors.light;
const messageOf = (error: unknown, fallback: string) =>
  (error as { data?: { message?: string } })?.data?.message ?? fallback;

export function GeminiKeySettings() {
  const client = useQueryClient();
  const settings = useGetSettings();
  // gcTime 0 keeps the typed key out of the mutation cache.
  const save = useSaveGeminiKey({ mutation: { gcTime: 0 } });
  const remove = useDeleteGeminiKey();
  const [apiKey, setApiKey] = useState("");
  const [note, setNote] = useState("");
  const ready = !!settings.data?.keyReady;

  async function onSave() {
    setNote("");
    try {
      const next = await save.mutateAsync({ data: { apiKey: apiKey.trim() } });
      client.setQueryData(getGetSettingsQueryKey(), next);
      setApiKey("");
      save.reset();
      setNote("키를 확인하고 저장했습니다.");
    } catch (error) {
      setNote(messageOf(error, "키를 저장하지 못했습니다."));
    }
  }
  async function onDelete() {
    setNote("");
    try {
      client.setQueryData(getGetSettingsQueryKey(), await remove.mutateAsync());
      setNote("저장한 키를 삭제했습니다.");
    } catch (error) {
      setNote(messageOf(error, "삭제하지 못했습니다."));
    }
  }

  return (
    <Card>
      <Text style={ui.label}>Gemini API 키</Text>
      <Text style={[ui.meta, ready && { color: c.accent2 }]}>
        {ready ? "내 키 저장됨" : "저장된 키 없음 · Replit 크레딧 사용"}
      </Text>
      <Text style={ui.meta}>
        저장하면 Gemini 음성 합성과 아바타 이미지 생성에 내 키를 쓰고, 요금은
        Google 계정에 청구됩니다. 키는 서버에 암호화해 보관하며 화면에 다시
        보여주지 않습니다. AI 도우미 대화는 계속 Replit 크레딧을 사용합니다.
      </Text>
      <TextInput
        testID="gemini-api-key"
        accessibilityLabel="Gemini API 키"
        value={apiKey}
        onChangeText={setApiKey}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        placeholder={ready ? "새 키로 바꾸려면 입력" : "Google AI Studio에서 만든 키"}
        placeholderTextColor={c.soft}
        style={styles.input}
      />
      <Btn
        testID="gemini-api-key-save"
        title={ready ? "키 바꾸기" : "키 저장"}
        onPress={() => void onSave()}
        disabled={apiKey.trim().length < 20}
        busy={save.isPending}
      />
      {!!settings.data?.configured && (
        <Btn
          title="저장된 키 삭제"
          kind="danger"
          onPress={() => void onDelete()}
          busy={remove.isPending}
        />
      )}
      {!!note && (
        <Text accessibilityLiveRegion="polite" style={ui.meta}>
          {note}
        </Text>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  input: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: c.line,
    backgroundColor: c.surface,
    color: c.ink,
    paddingHorizontal: 14,
    fontSize: 15,
  },
});
