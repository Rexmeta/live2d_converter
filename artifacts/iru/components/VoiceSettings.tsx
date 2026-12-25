import React, { useState } from "react";
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import * as SecureStore from "expo-secure-store";
import { useQueryClient } from "@tanstack/react-query";
import {
  useGetSettings,
  useGetVoice,
  useSaveVoice,
  VoiceChoiceProvider,
  VoiceChoiceSpeed,
  type VoiceChoice,
  type VoiceChoiceProvider as VoiceProvider,
} from "@workspace/api-client-react";
import { Btn, Card, ui } from "./ui";
import { SpeechFrame, voiceKey } from "./MotionPlayer";
import { sample } from "./speechPanel";
import { geminiVoiceKeyStorageName } from "@/lib/geminiVoiceKey";
import colors from "@/constants/colors";
const c = colors.light;
const initial: VoiceChoice = {
  provider: "openai",
  model: "gpt-audio-mini",
  voice: "alloy",
  speed: 1,
};
const models: Record<VoiceProvider, VoiceChoice["model"][]> = {
  openai: ["gpt-audio-mini", "gpt-audio"],
  gemini: ["gemini-3.8-flash-tts", "gemini-3.8-flash-lite-tts"],
};
const voices: Record<VoiceProvider, VoiceChoice["voice"][]> = {
  openai: ["alloy", "ash", "coral", "echo", "sage", "shimmer"],
  gemini: [
    "Zephyr",
    "Puck",
    "Charon",
    "Kore",
    "Fenrir",
    "Leda",
    "Orus",
    "Aoede",
    "Callirrhoe",
    "Autonoe",
    "Enceladus",
    "Iapetus",
    "Umbriel",
    "Algieba",
    "Despina",
    "Erinome",
    "Algenib",
    "Rasalgethi",
    "Laomedeia",
    "Achernar",
    "Alnilam",
    "Schedar",
    "Gacrux",
    "Pulcherrima",
    "Achird",
    "Zubenelgenubi",
    "Vindemiatrix",
    "Sadachbia",
    "Sadaltager",
    "Sulafat",
  ],
};
const providerLabels: Record<VoiceProvider, string> = {
  openai: "OpenAI",
  gemini: "Gemini",
};
function Choices<T extends string | number>({
  label,
  values,
  value,
  change,
  display,
}: {
  label: string;
  values: T[];
  value: T;
  change: (v: T) => void;
  display?: (v: T) => string;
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
              {typeof v === "number" ? `${v}×` : display?.(v) ?? v}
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
  const [deviceKey, setDeviceKey] = useState(false);
  const keyReady = !!useGetSettings().data?.keyReady;
  const [keyBusy, setKeyBusy] = useState(false);
  const choice = draft ?? data?.selection ?? initial;
  React.useEffect(() => {
    if (Platform.OS === "web") {
      return;
    }
    let active = true;
    void SecureStore.getItemAsync(geminiVoiceKeyStorageName(id))
      .then((key) => {
        if (active) setDeviceKey(!!key);
      })
      .catch(() => {
        if (active) setDeviceKey(false);
      });
    return () => {
      active = false;
    };
  }, [id]);

  function change(patch: Partial<VoiceChoice>) {
    const provider = patch.provider ?? choice.provider;
    if (patch.provider && patch.provider !== choice.provider) {
      setDraft({
        provider,
        model: models[provider][0],
        voice: voices[provider][0],
        speed: choice.speed,
      });
    } else {
      setDraft({ ...choice, ...patch });
    }
    setNote("");
  }

  async function removeGeminiKey() {
    if (Platform.OS === "web") return;
    setKeyBusy(true);
    setNote("");
    try {
      await SecureStore.deleteItemAsync(geminiVoiceKeyStorageName(id));
      setDeviceKey(false);
      setNote("이 기기에 저장한 Gemini 키를 삭제했습니다.");
    } catch {
      setNote("Gemini 키를 삭제하지 못했습니다.");
    } finally {
      setKeyBusy(false);
    }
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
  const availableProviders = data?.availableProviders ?? [];
  const geminiTenSecondRate =
    choice.model === "gemini-3.8-flash-lite-tts" ? "$0.0015" : "$0.00225";
  const geminiTenSecondRate2027 =
    choice.model === "gemini-3.8-flash-lite-tts" ? "$0.003" : "$0.0045";
  const canSaveChoice =
    choice.provider === "gemini"
      ? keyReady || deviceKey
      : availableProviders.includes("openai");

  return (
    <Card>
      <Text style={ui.label}>음성 모델</Text>
      <Text style={[ui.meta, { color: saved ? c.accent2 : c.soft }]}>
        {!data
          ? isError
            ? "연결 확인 실패"
            : "연결 확인 중…"
          : saved
            ? `저장됨 · ${providerLabels[saved.provider]} / ${saved.model} / ${saved.voice} / ${saved.speed}×`
            : "연결 안 됨"}
      </Text>
      {isError ? (
        <>
          <Text style={ui.meta}>네트워크와 로그인 상태를 확인하세요.</Text>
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
                label="음성 공급자"
                values={availableProviders}
                value={choice.provider}
                change={(provider) => change({ provider })}
                display={(provider) => providerLabels[provider]}
              />
              <Choices
                label="합성 모델"
                values={models[choice.provider]}
                value={choice.model}
                change={(model) => change({ model })}
              />
              <Choices
                label="목소리"
                values={voices[choice.provider]}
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
            {choice.provider === "gemini" ? (
              <>
                <Text style={ui.meta}>
                  문장과 음성 요청은 Gemini로 전송됩니다. 미리듣기와 아바타 발화
                  각각 Google 사용량이 발생합니다. 현재 선택 모델의 유료 오디오
                  요금 기준은 10초당 약 {geminiTenSecondRate}(2026년 12월
                  31일까지), 2027년 1월 1일부터 약 {geminiTenSecondRate2027}이며
                  입력 텍스트 요금은 별도입니다. 무료 등급은 무료 사용 한도가
                  있지만 입력이 Google 제품 개선에 사용될 수 있습니다. 계정당
                  분당 5회, 한 번에 300자까지 가능합니다.
                </Text>
                <Text style={ui.meta}>
                  {keyReady
                    ? "저장한 Gemini 키를 사용합니다."
                    : "위의 ‘Gemini API 키’에서 키를 저장하면 이 음성을 쓸 수 있습니다."}
                </Text>
                {deviceKey && (
                  <Btn
                    testID="gemini-tts-delete-key"
                    title="이 기기에 남은 예전 키 삭제"
                    kind="danger"
                    onPress={() => void removeGeminiKey()}
                    disabled={keyBusy}
                  />
                )}
              </>
            ) : (
              <Text style={ui.meta}>
                문장은 OpenAI로 전송됩니다. 미리듣기와 재시도도 사용량에 따라
                Replit 크레딧이 차감됩니다. mini가 더 저렴합니다. 계정당 분당
                5회, 한 번에 300자까지 가능합니다.
              </Text>
            )}
            <Text style={{ color: c.ink, lineHeight: 22 }}>“{sample}”</Text>
            {!save.isPending && (
              <View style={{ height: 94 }}>
                <SpeechFrame
                  key={JSON.stringify(choice)}
                  selection={choice}
                  userId={id}
                />
              </View>
            )}
            <Btn
              title="저장하고 연결"
              onPress={() => void update(choice)}
              busy={save.isPending}
              disabled={!canSaveChoice}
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
