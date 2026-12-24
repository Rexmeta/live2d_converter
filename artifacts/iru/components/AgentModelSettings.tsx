import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetSettingsQueryKey,
  useGetSettings,
  useSaveAgentModel,
  type AgentModelSelectionModel,
  type AgentModelSelectionProvider,
} from "@workspace/api-client-react";
import { Btn, Card, ui } from "./ui";
import colors from "@/constants/colors";

const c = colors.light;
const models: Record<AgentModelSelectionProvider, AgentModelSelectionModel[]> =
  {
    gemini: ["gemini-4-neon", "gemini-4-hydrogen", "gemini-3.8-flash"],
    openai: ["gpt-6.1-sol", "gpt-6-luna", "gpt-6-astra"],
    anthropic: ["claude-sonnet-5-6", "claude-haiku-5-5", "claude-opus-5-6"],
  };
const providers: {
  id: AgentModelSelectionProvider;
  label: string;
}[] = [
  { id: "gemini", label: "Gemini" },
  { id: "openai", label: "ChatGPT" },
  { id: "anthropic", label: "Claude" },
];
const defaultModel: Record<
  AgentModelSelectionProvider,
  AgentModelSelectionModel
> = {
  gemini: "gemini-4-neon",
  openai: "gpt-6.1-sol",
  anthropic: "claude-sonnet-5-6",
};

export function AgentModelSettings() {
  const queryClient = useQueryClient();
  const query = useGetSettings();
  const save = useSaveAgentModel();
  const [provider, setProvider] =
    React.useState<AgentModelSelectionProvider>("gemini");
  const [model, setModel] = React.useState<AgentModelSelectionModel>(
    defaultModel.gemini,
  );
  const [note, setNote] = React.useState("");

  React.useEffect(() => {
    if (query.data) {
      const savedProvider = providers.find(
        (item) => item.id === query.data?.agentProvider,
      )?.id;
      if (savedProvider) {
        setProvider(savedProvider);
        const savedModel = models[savedProvider].find(
          (item) => item === query.data?.agentModel,
        );
        setModel(savedModel ?? defaultModel[savedProvider]);
      }
    }
  }, [query.data]);

  async function persist() {
    setNote("");
    try {
      const next = await save.mutateAsync({ data: { provider, model } });
      queryClient.setQueryData(getGetSettingsQueryKey(), next);
      setNote("기본 AI 모델로 저장했습니다.");
    } catch (e) {
      setNote(
        (e as { data?: { message?: string } })?.data?.message ??
          "저장하지 못했습니다. 연결을 확인하고 다시 시도하세요.",
      );
    }
  }

  const configured = query.data?.availableProviders ?? [];
  const dirty =
    !!query.data &&
    (provider !== query.data.agentProvider || model !== query.data.agentModel);

  return (
    <Card>
      <Text style={ui.label}>AI 모델</Text>
      <Text style={ui.meta}>
        AI 도우미 대화와 AI 디자인에 사용합니다. 기본은 Gemini입니다. Claude는
        그림을 만들 수 없어 AI 디자인에는 Gemini를 씁니다. 사용량에 따라 Replit
        크레딧이 차감되며 음성 합성은 OpenAI를 사용합니다.
      </Text>
      {query.isError ? (
        <Text accessibilityRole="alert" style={ui.meta}>
          설정을 불러오지 못했습니다. 네트워크와 로그인 상태를 확인하세요.
        </Text>
      ) : (
        <>
          <View style={styles.row}>
            {providers.map((item) => {
              const enabled = configured.includes(item.id);
              const selected = provider === item.id;
              return (
                <Pressable
                  key={item.id}
                  accessibilityRole="radio"
                  accessibilityState={{
                    checked: selected,
                    disabled: !enabled || save.isPending,
                  }}
                  disabled={!enabled || save.isPending}
                  onPress={() => {
                    setProvider(item.id);
                    setModel(defaultModel[item.id]);
                    setNote("");
                  }}
                  style={[
                    styles.option,
                    selected && styles.selected,
                    !enabled && styles.unavailable,
                  ]}
                >
                  <Text
                    style={[styles.optionText, selected && styles.selectedText]}
                  >
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={ui.meta}>모델</Text>
          <View style={styles.row}>
            {models[provider].map((item) => (
              <Pressable
                key={item}
                accessibilityRole="radio"
                accessibilityState={{
                  checked: model === item,
                  disabled: save.isPending,
                }}
                disabled={save.isPending}
                onPress={() => {
                  setModel(item);
                  setNote("");
                }}
                style={[styles.option, model === item && styles.selected]}
              >
                <Text
                  style={[
                    styles.optionText,
                    model === item && styles.selectedText,
                  ]}
                >
                  {item}
                </Text>
              </Pressable>
            ))}
          </View>
          {!configured.includes(provider) && (
            <Text style={ui.meta}>
              {providers.find((p) => p.id === provider)?.label} 연동이 아직
              준비되지 않았습니다. 다른 AI를 선택하세요.
            </Text>
          )}
          {query.data && (
            <Text style={ui.meta}>
              현재 사용 중 ·{" "}
              {providers.find((p) => p.id === query.data.agentProvider)?.label}{" "}
              / {query.data.agentModel}
            </Text>
          )}
          <Btn
            title="기본 AI 모델 저장"
            onPress={() => void persist()}
            disabled={!dirty || !configured.includes(provider)}
            busy={save.isPending}
          />
        </>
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
  row: { flexDirection: "row", gap: 7, flexWrap: "wrap" },
  option: {
    flexGrow: 1,
    minHeight: 42,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    backgroundColor: c.surface,
    paddingHorizontal: 10,
  },
  selected: { backgroundColor: c.lavender },
  unavailable: { opacity: 0.42 },
  optionText: { color: c.ink, fontSize: 13, fontWeight: "600" },
  selectedText: { color: c.night },
});
