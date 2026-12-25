import React, { useState } from "react";
import { Alert, Platform, Pressable, Share, Text, View } from "react-native";
import { useIsFocused } from "expo-router";
import {
  getGetLinkQueryKey,
  useCreateLinkKey,
  useDeleteLinkKey,
  useGetLink,
  useSendLinkReply,
  type LinkAgentChoiceAgent,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Btn, Card, Field, ui } from "./ui";
import colors from "@/constants/colors";
const c = colors.light;

const names: Record<LinkAgentChoiceAgent, string> = {
  pickle: "피클",
  dots: "닷즈",
  muse: "뮤즈",
  other: "다른 에이전트",
};
const agents = Object.keys(names) as LinkAgentChoiceAgent[];

// The text a person pastes into each service to connect it to the avatar.
function guide(agent: LinkAgentChoiceAgent, key: string) {
  const base = `https://${process.env.EXPO_PUBLIC_DOMAIN}/api/link`;
  const http = `HTTP 연결 (인증 헤더: Authorization: Bearer ${key})
- 말하기: POST ${base}/say  본문 {"text":"300자 이내"}
- 답장 읽기: GET ${base}/replies?after=<cursor>`;
  const mcp = `${base}/mcp/${key}`;
  if (agent === "pickle")
    return `피클에게 아래 내용을 보내세요. 키는 보관함(Secrets)에 저장해 달라고 하세요.

내 안드로이드 아바타에게 알려 줄 일이 있으면 아래 API를 써 줘.
${http}`;
  if (agent === "dots")
    return `ChatGPT의 플러그인에서 사용자 MCP 서버를 추가하고, 인증은 '없음'으로 하세요. 주소에 키가 들어 있습니다.

${mcp}`;
  if (agent === "muse")
    return `뮤즈에게 아래 내용을 보내세요.

이 MCP 서버를 커스텀 커넥터로 연결해 줘. 알려 줄 일이 있으면 avatar_say 도구로 내 아바타에게 말해 줘.
주소: ${base}/mcp
인증: Bearer ${key}`;
  return `MCP 서버 주소 (키 포함)
${mcp}

${http}`;
}

export function AgentLinkSettings({ id }: { id: string }) {
  const client = useQueryClient();
  const focused = useIsFocused();
  const queryKey = [...getGetLinkQueryKey(), id];
  const link = useGetLink({
    query: { queryKey, refetchInterval: focused ? 8000 : false },
  });
  const create = useCreateLinkKey(),
    remove = useDeleteLinkKey(),
    reply = useSendLinkReply();
  const [agent, setAgent] = useState<LinkAgentChoiceAgent>("pickle");
  // Shown once: the server keeps only a hash of the key.
  const [issued, setIssued] = useState("");
  const [text, setText] = useState("");
  const [note, setNote] = useState("");
  const state = link.data?.agents.find((a) => a.agent === agent);
  const messages = (link.data?.messages ?? []).filter((m) => m.agent === agent);
  const refresh = () => client.invalidateQueries({ queryKey });
  const fail = () =>
    setNote("요청하지 못했습니다. 연결을 확인하고 다시 시도하세요.");

  async function connect() {
    setNote("");
    try {
      const { key } = await create.mutateAsync({ data: { agent } });
      setIssued(guide(agent, key));
      void refresh();
    } catch {
      fail();
    }
  }
  function confirmConnect() {
    const message = "이전 연결 키는 바로 사용할 수 없게 됩니다.";
    if (!state?.connected) void connect();
    else if (Platform.OS === "web") {
      if (window.confirm(message)) void connect();
    } else
      Alert.alert("연결 정보 새로 만들기", message, [
        { text: "취소", style: "cancel" },
        { text: "새로 만들기", onPress: () => void connect() },
      ]);
  }
  async function send() {
    setNote("");
    try {
      await reply.mutateAsync({ data: { agent, text: text.trim() } });
      setText("");
      void refresh();
    } catch {
      fail();
    }
  }

  return (
    <Card>
      <Text style={ui.label}>외부 에이전트 연결</Text>
      <Text style={ui.meta}>
        연결한 에이전트가 보낸 말을 화면 위 안드로이드 아바타가 말풍선과 기기
        음성으로 전합니다. 아바타에게는 말만 전달되며 휴대폰을 조작할 수
        없습니다.
      </Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {agents.map((a) => (
          <Pressable
            key={a}
            testID={"link-" + a}
            accessibilityRole="button"
            onPress={() => {
              setAgent(a);
              setIssued("");
              setNote("");
            }}
            style={{
              paddingVertical: 10,
              paddingHorizontal: 14,
              borderRadius: 12,
              backgroundColor: a === agent ? c.glow : c.surface,
            }}
          >
            <Text style={{ color: c.ink }}>
              {names[a]}
              {link.data?.agents.find((x) => x.agent === a)?.connected
                ? " ✓"
                : ""}
            </Text>
          </Pressable>
        ))}
      </View>
      <Text style={ui.meta}>
        {!state?.connected
          ? "연결 정보가 없습니다."
          : state.lastUsedAt
            ? `마지막 접속 ${new Date(state.lastUsedAt).toLocaleString("ko-KR")}`
            : "연결 정보를 만들었습니다. 아직 접속한 적이 없습니다."}
      </Text>
      <Btn
        testID="link-create"
        title={state?.connected ? "연결 정보 새로 만들기" : "연결 정보 만들기"}
        busy={create.isPending}
        onPress={confirmConnect}
      />
      {state?.connected && (
        <Btn
          kind="danger"
          title="연결 해제"
          busy={remove.isPending}
          onPress={() => {
            setIssued("");
            remove.mutateAsync({ agent }).then(refresh, fail);
          }}
        />
      )}
      {!!issued && (
        <>
          <Text
            testID="link-guide"
            selectable
            style={{
              color: c.ink,
              backgroundColor: c.surface,
              borderRadius: 12,
              padding: 12,
              fontSize: 13,
              lineHeight: 20,
            }}
          >
            {issued}
          </Text>
          <Text style={ui.meta}>
            이 내용은 지금만 보입니다. 키를 가진 사람은 내 아바타로 말을 보낼 수
            있으니 다른 사람에게 공유하지 마세요.
          </Text>
          <Btn
            kind="quiet"
            title="복사 · 공유"
            onPress={() => {
              void (Platform.OS === "web"
                ? navigator.clipboard.writeText(issued)
                : Share.share({ message: issued })
              ).catch(() => setNote("길게 눌러 직접 복사하세요."));
            }}
          />
        </>
      )}
      <Text style={ui.label}>{names[agent]} 메시지</Text>
      {messages.length === 0 && (
        <Text style={ui.meta}>아직 주고받은 메시지가 없습니다.</Text>
      )}
      {messages
        .slice(0, 8)
        .reverse()
        .map((m) => (
          <Text
            key={m.id}
            style={{ color: m.fromUser ? c.accent2 : c.ink, fontSize: 14 }}
          >
            {m.fromUser ? "나" : names[agent]}: {m.text}
          </Text>
        ))}
      <Field
        label="답장"
        value={text}
        maxLength={300}
        onChangeText={setText}
        placeholder="에이전트에게 남길 말"
      />
      <Btn
        kind="quiet"
        title="답장 남기기"
        disabled={!text.trim() || !state?.connected}
        busy={reply.isPending}
        onPress={() => void send()}
      />
      {!!(note || link.isError) && (
        <Text style={ui.error}>
          {note || "연결 상태를 불러오지 못했습니다."}
        </Text>
      )}
    </Card>
  );
}
