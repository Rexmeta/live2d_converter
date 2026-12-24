import React, { useEffect, useRef, useState } from "react";
import {
  AppState,
  Keyboard,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useGetSettings } from "@workspace/api-client-react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Btn, Card, Field, ui } from "../ui";
import colors from "@/constants/colors";
import { storage } from "./device";
import { describe, endpoint, type Action } from "./actions";
import { active, candidates, execute, propose } from "./agent";

const c = colors.light;
const blank = { question: "", answer: "" };
const builtin = "builtin";
const vendors = { gemini: "Gemini", openai: "ChatGPT", anthropic: "Claude" };
const styles = StyleSheet.create({
  frame: { flex: 1, backgroundColor: c.night },
  content: {
    padding: 20,
    gap: 14,
    width: "100%",
    maxWidth: 520,
    alignSelf: "center",
  },
  row: { flexDirection: "row", gap: 8 },
  answer: { color: c.ink, fontSize: 16, lineHeight: 24 },
  status: { color: c.lavender, fontSize: 15, lineHeight: 22 },
});
export function AgentPanel({
  user,
  close,
}: {
  user: string;
  close: () => void;
}) {
  const saved = React.useMemo(
    () => storage("iru-agent-" + encodeURIComponent(user)),
    [user],
  );
  const [provider, setProvider] = useState(() => {
    try {
      const value = saved.read() || "";
      if (value && value !== builtin) endpoint(value);
      return value;
    } catch {
      return "";
    }
  });
  const [config, setConfig] = useState(!provider);
  const [custom, setCustom] = useState(!!provider && provider !== builtin);
  const [host, setHost] = useState(custom ? provider : "");
  const [text, setText] = useState("");
  const [previous, setPrevious] = useState(blank);
  const [proposal, setProposal] = useState<Action | null>(null);
  const [selected, setSelected] = useState(-1);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const job = useRef<AbortController | null>(null);
  const running = useRef(false);
  const handoff = useRef("");
  const [executing, setExecuting] = useState(false);
  const ticket = useRef(0);
  const inset = useSafeAreaInsets();
  // Name the provider that receives the request before the user consents.
  const settings = useGetSettings();
  const vendor = settings.data
    ? `${vendors[settings.data.agentProvider]} ${settings.data.agentModel}`
    : "설정에서 고른 AI";
  const name = (value: string) =>
    value === builtin ? `이루 · ${vendor}` : value;
  const choices = proposal ? candidates(proposal) : [];
  function reset(message: string, preserveResult = false) {
    if (!preserveResult) handoff.current = "";
    ticket.current++;
    job.current?.abort();
    job.current = null;
    setBusy(false);
    setProposal(null);
    setSelected(-1);
    setNote(handoff.current || message);
  }
  function clear() {
    reset("");
    setPrevious(blank);
    setText("");
  }
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active") {
        ticket.current++;
        if (!running.current) {
          reset("잠금 또는 화면 전환으로 대화와 대기 작업을 지웠습니다.", true);
          setPrevious(blank);
          setText("");
        }
      }
    });
    return () => {
      ticket.current++;
      sub.remove();
      job.current?.abort();
    };
  }, []);
  function disconnect() {
    clear();
    setProvider("");
    setHost("");
    setCustom(false);
    setConfig(true);
    try {
      saved.remove();
      setNote("연결과 작업 권한을 해제했습니다.");
    } catch {
      setNote(
        "현재 연결은 종료했지만 기기 저장본 삭제에 실패했습니다. 다시 시도하세요.",
      );
    }
  }
  async function send(test: boolean) {
    if (job.current || running.current) return;
    Keyboard.dismiss();
    if (!active()) return reset("화면 잠금을 해제한 뒤 다시 시도하세요.");
    const next = test ? (custom ? host.trim() : builtin) : provider;
    if (test && custom) {
      try {
        endpoint(next);
      } catch {
        return reset("키나 경로 없이 HTTPS 도메인만 입력하세요.");
      }
    }
    const request = test ? "연결 테스트" : text.trim();
    reset("");
    setBusy(true);
    const controller = new AbortController();
    job.current = controller;
    const timer = setTimeout(() => {
      if (job.current === controller)
        reset("응답 시간이 초과되었습니다. 다시 시도하세요.");
    }, 35000);
    try {
      const a = await propose(
        next,
        request,
        test ? blank : previous,
        controller.signal,
      );
      if (controller.signal.aborted || !active()) return;
      if (test) {
        if (a.kind !== "reply") throw Error("test");
        try {
          saved.write(next);
        } catch {
          return reset("연결 정보를 저장할 공간을 확인하세요.");
        }
        clear();
        setProvider(next);
        setConfig(false);
        setNote("테스트에 성공해 연결했습니다.");
      } else {
        setPrevious({ question: request, answer: describe(a) });
        setText("");
        setProposal(a);
        if (candidates(a).length === 1) setSelected(0);
      }
    } catch (e) {
      if (!controller.signal.aborted)
        reset(
          (e as { data?: { message?: string } })?.data?.message ??
            "연결 또는 응답 형식을 확인하세요. 번호와 일정 시간을 정확히 입력해 다시 요청하세요. 실행하지 않았습니다.",
        );
    } finally {
      clearTimeout(timer);
      if (job.current === controller) {
        job.current = null;
        setBusy(false);
      }
    }
  }
  async function run() {
    if (!proposal || running.current || !choices[selected]) return;
    if (!active()) return reset("잠금을 해제하고 다시 요청하세요.");
    running.current = true;
    setExecuting(true);
    const id = ++ticket.current;
    setBusy(true);
    setProposal(null);
    setPrevious(blank);
    setNote("기기 응답을 기다리고 있습니다.");
    try {
      handoff.current = await execute(
        proposal,
        selected,
        () => ticket.current === id,
      );
      setNote(handoff.current);
    } catch {
      setNote(
        "열지 못했습니다. 잠금·권한·앱 설치 및 팝업 설정을 확인하거나 다른 앱을 선택하세요.\n" +
          describe(proposal),
      );
    } finally {
      running.current = false;
      setExecuting(false);
      setBusy(false);
    }
  }
  return (
    <KeyboardAvoidingView behavior="padding" style={styles.frame}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: Platform.OS === "web" ? 67 : inset.top + 16,
            paddingBottom: Math.max(inset.bottom, 34),
          },
        ]}
      >
        <View style={styles.row}>
          <Text style={[ui.title, { flex: 1, alignSelf: "center" }]}>
            AI 에이전트
          </Text>
          <Btn title="닫기" kind="quiet" onPress={close} />
        </View>
        <Text style={ui.meta}>
          {provider ? "연결됨 · " + name(provider) : "연결 안 됨"}
        </Text>
        {!!note && (
          <Text
            selectable
            accessibilityLiveRegion="polite"
            style={styles.status}
          >
            {note}
          </Text>
        )}
        {config ? (
          <Card>
            <Text style={ui.label}>연결 방식</Text>
            <View style={styles.row}>
              {["기본 제공", "직접 지정"].map((v, i) => (
                <View key={v} style={{ flex: 1 }}>
                  <Btn
                    disabled={busy}
                    title={v}
                    kind={custom === !!i ? "primary" : "quiet"}
                    onPress={() => {
                      setNote("");
                      setCustom(!!i);
                    }}
                  />
                </View>
              ))}
            </View>
            {custom ? (
              <>
                <Field
                  testID="agent-host"
                  label="호환 서버 · HTTPS"
                  editable={!busy}
                  keyboardType="url"
                  placeholder="https://agent.example.com"
                  value={host}
                  onChangeText={setHost}
                  maxLength={200}
                />
                <Text style={ui.meta}>
                  신뢰하는 서버만 사용하세요. /iru-agent에 JSON을 보냅니다. 키
                  없는 방식이며 주소만 기기에 저장합니다. 제공자 요금 및 보관
                  정책이 적용됩니다.
                </Text>
              </>
            ) : (
              <Text style={ui.meta}>
                이루 · {vendor}. 별도 키 없이 테스트와 대화마다 Replit 크레딧을
                사용합니다. 모델은 설정 탭에서 바꿀 수 있습니다.
              </Text>
            )}
            <Text style={ui.meta}>
              테스트는 ‘연결 테스트’와 현지 시각을, 대화는 요청 문장과 직전 대화
              한 쌍, 현지 시각을 선택한 서버에 보냅니다. 연락처나 화면을 읽지
              않습니다.
            </Text>
            <Btn
              title="동의하고 테스트 후 연결"
              busy={busy}
              onPress={() => send(true)}
            />
            {!!provider && (
              <Btn
                title="기존 연결로 돌아가기"
                disabled={busy}
                kind="quiet"
                onPress={() => {
                  clear();
                  setConfig(false);
                }}
              />
            )}
          </Card>
        ) : (
          <>
            {proposal && (
              <Card>
                <Text style={ui.meta}>{previous.question}</Text>
                {proposal.kind !== "reply" && (
                  <Text style={ui.label}>실행 전 확인</Text>
                )}
                <Text selectable style={styles.answer}>
                  {describe(proposal)}
                </Text>
                {choices.some((v) => v.label.includes("검색")) && (
                  <Text style={ui.meta}>
                    직접 열 수 없는 앱입니다. 스토어에서 찾아보세요.
                  </Text>
                )}
                {choices.length > 1 && (
                  <Text style={ui.meta}>전달할 앱을 선택하세요.</Text>
                )}
                {choices.map((item, i) => (
                  <Btn
                    key={item.label}
                    title={(selected === i ? "선택 · " : "") + item.label}
                    kind="quiet"
                    onPress={() => setSelected(i)}
                  />
                ))}
                {choices[selected] && (
                  <>
                    <Text style={ui.meta}>
                      위 내용을 {choices[selected].label}에 전달합니다. 링크는
                      웹에서 열릴 수 있습니다.
                    </Text>
                    <Btn title="확인하고 열기" onPress={run} />
                  </>
                )}
                {!choices.length && proposal.kind !== "reply" && (
                  <Text style={ui.meta}>
                    이 기기에서는 열 수 없습니다. 초안을 복사해 휴대폰에서
                    작성하세요.
                  </Text>
                )}
                <Btn
                  title={
                    proposal.kind === "reply" ? "대화 지우기" : "거부 · 취소"
                  }
                  kind="quiet"
                  onPress={() => {
                    clear();
                    setNote("취소했습니다. 실행하지 않았습니다.");
                  }}
                />
              </Card>
            )}
            {(!proposal || proposal.kind === "reply") && (
              <Card>
                <Field
                  testID="agent-text"
                  label="무엇을 도와드릴까요?"
                  multiline
                  maxLength={600}
                  editable={!busy}
                  value={text}
                  onChangeText={setText}
                  placeholder="서울역까지 길 찾아줘"
                />
                <Text style={ui.meta}>
                  키보드 마이크로 받아쓰거나 직접 입력하세요. 음성 권한은 키보드
                  설정에서 관리합니다. 예: 유튜브 열기, 내일 오후 3시 회의 등록,
                  전화번호와 문자 초안 요청
                </Text>
                <Text style={ui.meta}>
                  {provider === builtin
                    ? `${vendor} · Replit 크레딧 사용`
                    : "지정 서버 · 제공자 요금 적용"}{" "}
                  · 요청과 직전 대화, 현지 시각 전송
                </Text>
                <Btn
                  title="요청 보내기"
                  busy={busy}
                  disabled={!text.trim()}
                  onPress={() => send(false)}
                />
              </Card>
            )}
            <Btn
              title="연결 변경 · 다시 테스트"
              disabled={busy}
              kind="quiet"
              onPress={() => {
                clear();
                setConfig(true);
              }}
            />
          </>
        )}
        {busy && !executing && (
          <Btn
            title="요청 취소"
            kind="quiet"
            onPress={() => {
              clear();
              setNote(
                "요청을 취소했습니다. 이미 전송된 요청에는 비용이 발생할 수 있습니다.",
              );
            }}
          />
        )}
        {!!provider && (
          <Btn
            title="연결 해제 · 권한 철회"
            disabled={busy}
            kind="danger"
            onPress={disconnect}
          />
        )}
        <Text style={ui.meta}>
          잠금 중에는 실행하지 않습니다. 삭제·예약·자동 발송은 지원하지
          않습니다.{" "}
          {Platform.OS === "android"
            ? "Android는 저장이나 전송 결과를 알려 주지 않을 수 있습니다."
            : Platform.OS === "ios"
              ? "iOS 17 미만은 Google 캘린더 링크만 지원합니다."
              : "웹에서는 링크와 초안만 지원합니다."}
        </Text>
        {Platform.OS !== "web" && (
          <Btn
            title="기기 앱 권한 설정"
            kind="quiet"
            disabled={busy}
            onPress={() =>
              void Linking.openSettings().catch(() =>
                setNote("기기 설정에서 직접 확인하세요."),
              )
            }
          />
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
