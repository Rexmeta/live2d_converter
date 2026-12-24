import React, { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import {
  useGetVoice,
  useSaveVoice,
  VoiceChoiceModel,
  VoiceChoiceSpeed,
  VoiceChoiceVoice,
  type VoiceChoice,
} from "@workspace/api-client-react";
import { Btn, Card, ui } from "./ui";
import { SpeechFrame, voiceKey } from "./MotionPlayer";
import { sample } from "./speechPanel";
import colors from "@/constants/colors";
const c = colors.light;
const initial: VoiceChoice = {
  model: "gpt-audio-mini",
  voice: "alloy",
  speed: 1,
};
function Choices<T extends string | number>({
  label,
  values,
  value,
  change,
}: {
  label: string;
  values: T[];
  value: T;
  change: (v: T) => void;
}) {
  return (
    <View style={styles.group}>
      <Text style={ui.label}>{label}</Text>
      <View style={styles.row}>
        {values.map((v) => (
          <Pressable
            key={v}
            testID={`voice-${v}`}
            accessibilityRole="radio"
            accessibilityState={{ checked: value === v }}
            onPress={() => change(v)}
            style={[styles.option, value === v && styles.selected]}
          >
            <Text
              style={{
                color: value === v ? c.night : c.ink,
                fontWeight: "600",
              }}
            >
              {typeof v === "number" ? `${v}×` : v}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}
export function VoiceSettings({ id }: { id: string }) {
  const client = useQueryClient();
  const queryKey = voiceKey(id);
  const { data, isError, refetch } = useGetVoice({ query: { queryKey } });
  const save = useSaveVoice();
  const [draft, setDraft] = useState<VoiceChoice>();
  const [note, setNote] = useState("");
  const choice = draft ?? data?.selection ?? initial;
  function change(patch: Partial<VoiceChoice>) {
    setDraft({ ...choice, ...patch });
    setNote("");
  }
  async function update(selection?: VoiceChoice) {
    setNote("");
    try {
      const next = await save.mutateAsync({ data: { selection } });
      await client.cancelQueries({ queryKey });
      client.setQueryData(queryKey, next);
      setDraft(undefined);
      setNote(
        selection
          ? "저장했습니다. 실행 화면의 음성 탭에서 말할 수 있어요."
          : "연결을 해제했습니다.",
      );
    } catch (e) {
      setNote(
        (e as { data?: { message?: string } })?.data?.message ??
          "저장할 수 없습니다. 연결을 확인하고 다시 시도하세요.",
      );
    }
  }
  const saved = data?.selection;
  return (
    <Card>
      <Text style={ui.label}>음성 모델 · OpenAI</Text>
      <Text style={[ui.meta, { color: saved ? c.accent2 : c.soft }]}>
        {!data
          ? isError
            ? "연결 확인 실패"
            : "연결 확인 중…"
          : saved
            ? `저장됨 · ${saved.model} / ${saved.voice} / ${saved.speed}×`
            : "연결 안 됨"}
      </Text>
      {isError || data?.available === false ? (
        <>
          <Text style={ui.meta}>
            {isError
              ? "네트워크와 로그인 상태를 확인하세요."
              : "서버에서 OpenAI 연동을 설정해야 합니다."}
          </Text>
          <Btn
            title="연결 다시 확인"
            kind="quiet"
            onPress={() => void refetch()}
          />
        </>
      ) : (
        data && (
          <>
            <View
              pointerEvents={save.isPending ? "none" : "auto"}
              style={styles.controls}
            >
              <Choices
                label="합성 모델"
                values={Object.values(VoiceChoiceModel)}
                value={choice.model}
                change={(model) => change({ model })}
              />
              <Choices
                label="목소리"
                values={Object.values(VoiceChoiceVoice)}
                value={choice.voice}
                change={(voice) => change({ voice })}
              />
              <Choices
                label="재생 속도"
                values={Object.values(VoiceChoiceSpeed).sort((a, b) => a - b)}
                value={choice.speed}
                change={(speed) => change({ speed })}
              />
            </View>
            <Text style={ui.meta}>
              AI 합성 음성 · 문장은 OpenAI로 전송됩니다. 미리듣기와 재시도도
              모델과 사용량에 따라 Replit 크레딧이 차감됩니다. mini가 더
              저렴합니다. 계정당 분당 5회, 한 번에 300자까지 가능합니다.
            </Text>
            <Text style={{ color: c.ink, lineHeight: 22 }}>“{sample}”</Text>
            {!save.isPending && (
              <View style={{ height: 94 }}>
                <SpeechFrame key={JSON.stringify(choice)} selection={choice} />
              </View>
            )}
            <Btn
              title="저장하고 연결"
              onPress={() => void update(choice)}
              busy={save.isPending}
            />
          </>
        )
      )}
      {saved && (
        <Btn
          title="연결 해제"
          kind="danger"
          onPress={() => void update()}
          disabled={save.isPending}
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
  controls: { gap: 16 },
  group: { gap: 8 },
  row: { flexDirection: "row", gap: 7, flexWrap: "wrap" },
  option: {
    minHeight: 42,
    justifyContent: "center",
    alignItems: "center",
    flexGrow: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    backgroundColor: c.surface,
  },
  selected: { backgroundColor: c.lavender },
});
