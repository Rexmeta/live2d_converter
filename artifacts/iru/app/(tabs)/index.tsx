import { WidgetLink, AvatarSelection } from "@/components/floating/Floating";
import { AvatarSetup, defaults, bgColors } from "@/components/AvatarSetup";
import { MotionPlayer } from "@/components/MotionPlayer";
import React, { useState } from "react";
import {
  View,
  Text,
  TextInput,
  Pressable,
  StyleSheet,
  Platform,
  Image,
  useWindowDimensions,
  ActivityIndicator,
  Modal,
  ScrollView,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { Feather, MaterialCommunityIcons } from "@expo/vector-icons";
import { StatusBar } from "expo-status-bar";
import * as Picker from "expo-image-picker";
import * as Haptics from "expo-haptics";
import { GenerationLog } from "@/components/GenerationLog";
import { PartsEditor } from "@/components/PartsEditor";
import {
  getPuppetJob,
  useMakePuppet,
  type PuppetResult,
  type PuppetParts,
  type PuppetReview,
  type PuppetResultHistoryItem as Entry,
} from "@workspace/api-client-react";
import { useAuth } from "@clerk/expo";
import { useRouter } from "expo-router";
import { KeyboardAwareScrollViewCompat } from "@/components/KeyboardAwareScrollViewCompat";
import { readArt, sample, saveCard } from "@/components/studioFiles";
import colors from "@/constants/colors";
import { Btn } from "@/components/ui";
const c = colors.light;
const tips = [
  "두 눈과 입이 잘 보이는 캐릭터 한 명을 선택하세요. 배경은 분리합니다.",
  "정자세는 눈과 어깨를 수평으로 맞추고 얼굴·머리카락·옷을 다시 그립니다. 재생 화면의 제어 탭에서 외형을 보정하고 저장할 수 있습니다.",
  "원본 유지는 Gemini로 정자세 그림을 만든 뒤 Live2D 방식 레이어로 움직입니다. 다시 그리기는 정면 자세와 보이지 않는 신체를 추정하며 외형이 달라질 수 있습니다.",
  "AI 디자인을 켜면 외부 이미지 편집 비용이 발생합니다. 끄면 서버에서 외형을 분석해 코드로 바로 그립니다.",
  "ZIP을 풀어 index.html을 실행하세요. 음성 탭에서 대화를 시연하거나 에이전트의 음성을 코드로 연결할 수 있습니다.",
];
export default function Studio() {
  const { isSignedIn } = useAuth(),
    router = useRouter();
  const inset = useSafeAreaInsets(),
    screen = useWindowDimensions();
  const [art, setArt] = useState<{
    uri: string;
    width: number;
    height: number;
    file?: Blob;
  }>({ uri: "", width: 580, height: 661 });
  const [name, setName] = useState("Iru"),
    [description, setDescription] = useState("");
  const [help, setHelp] = useState(false),
    [note, setNote] = useState(""),
    [busy, setBusy] = useState(false),
    [result, setResult] = useState<{
      zip: string;
      model: string;
    }>({ zip: "", model: "" });
  const [saved, setSaved] = useState(false);
  const [history, setHistory] = useState<Entry[]>([]);
  const [advice, setAdvice] = useState("");
  const [options, updateOptions] = useState(defaults);
  const neutral = options.restoration === "neutral";
  const locked = neutral || options.restoration === "identity";
  React.useEffect(
    () => () => {
      if (Platform.OS === "web" && art.uri.startsWith("blob:"))
        URL.revokeObjectURL(art.uri);
    },
    [art.uri],
  );
  const request = useMakePuppet();
  const done = !!result.zip;
  // 원본 유지: the drawn portrait and its outlines, kept so that adjusting
  // them again never pays for a new drawing.
  const [review, setReview] = useState<PuppetReview & { auto: PuppetParts }>();
  const [editing, setEditing] = useState(false);
  const identity = options.restoration === "identity";
  React.useEffect(() => {
    setReview(undefined);
    setEditing(false);
  }, [art.uri, options.scope, options.restoration]);
  const width = Math.min(screen.width, 490) - 40;
  const height = done
    ? 680
    : Math.min(330, Math.max(235, screen.height * 0.34));
  const display = art;
  const scale = Math.min(width / display.width, height / display.height);
  const w = display.width * scale,
    h = display.height * scale;
  function button(
    id: string,
    onPress: () => void,
    content: React.ReactNode,
    style: import("react-native").StyleProp<import("react-native").ViewStyle>,
  ) {
    return (
      <Pressable
        key={id}
        accessibilityRole="button"
        accessibilityLabel={id}
        disabled={busy}
        testID={id}
        onPress={onPress}
        style={({ pressed }) => [style, pressed && { opacity: 0.65 }]}
      >
        {content}
      </Pressable>
    );
  }
  const clear = () => {
    updateOptions((o) => ({ ...o, complete: false }));
    setHistory([]);
    setAdvice("");
    setNote("");
    setSaved(false);
    setResult({ zip: "", model: "" });
  };
  async function choose() {
    try {
      const pick = await Picker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        quality: 1,
      });
      if (pick.canceled) return;
      const a = pick.assets[0];
      if ((a.fileSize || 0) > 8 * 1024 * 1024) {
        setNote("8MB 이하 파일을 선택하세요.");
        return;
      }
      clear();
      setArt({ uri: a.uri, width: a.width, height: a.height, file: a.file });
      if (!name.trim() || (!art.uri && name === "Iru"))
        setName(a.fileName?.replace(/\.[^.]+$/, "").slice(0, 80) || "캐릭터");
    } catch {
      setNote("갤러리에서 이미지를 다시 선택하세요.");
    }
  }
  async function run(confirmed?: PuppetReview, redraw = false) {
    if (!name.trim()) {
      setNote("캐릭터 이름을 입력하세요.");
      return;
    }
    if (!done && !isSignedIn) {
      setNote("아바타를 생성하려면 로그인하세요.");
      router.push("/settings");
      return;
    }
    if (!done && identity && review && !confirmed && !redraw) {
      setEditing(true);
      return;
    }
    setEditing(false);
    setNote("");
    setBusy(true);
    let reading = !done;
    let prefix: Entry[] = [];
    const event = (text: string, warning = false) => {
      prefix = [...prefix, { at: Date.now(), text, warning }];
      setHistory(prefix);
    };
    if (!done) {
      setAdvice("");
      event(
        neutral
          ? "정자세 생성 · 얼굴과 몸통 분석"
          : locked
            ? "원본 유지 · Gemini 정자세 후 Live2D 구성"
            : "외형 분석 요청 · 기본 자세 자동 설계",
      );
    }
    try {
      if (done) {
        await saveCard(result.zip, `${name.trim()}-Iru-Agent`);
        setSaved(true);
        return;
      }
      const image = confirmed?.image ?? (await readArt(art.uri, art.file));
      reading = false;
      if (!image || image.length > 11500000) {
        setNote("8MB 이하 이미지를 선택하세요.");
        return;
      }
      const settle = async (first: PuppetResult) => {
        let current = first;
        const previous = prefix;
        while (current.job) {
          const id = current.job;
          await new Promise((done) => setTimeout(done, 2200));
          current = await getPuppetJob(id);
          if (current.history) {
            prefix = [...previous, ...current.history];
            setHistory(prefix);
          }
        }
        return current;
      };
      const { preview, scenery, outfit, ...settings } = options;
      const data = await settle(
        await request.mutateAsync({
          data: {
            ...settings,
            useThree: neutral ? settings.useThree : undefined,
            artStyle: neutral ? settings.artStyle : undefined,
            scenery: settings.backdrop === "custom" ? scenery : undefined,
            image,
            parts: confirmed?.parts,
            name: name.trim(),
            description: locked
              ? ""
              : settings.scope === "full" && outfit
                ? `${description}\n하의: ${outfit}`
                : description,
          },
        }),
      );
      if (data.review) {
        setReview({ ...data.review, auto: data.review.parts });
        setEditing(true);
        return;
      }
      if (!data.zip || !data.model) {
        setNote(data.message || "아바타 응답이 비어 있습니다.");
        return;
      }
      setResult(data);
      setSaved(false);
      if (Platform.OS !== "web") void Haptics.selectionAsync().catch(() => {});
    } catch (error) {
      const { status, data } =
        (error as { status?: number; data?: Partial<PuppetResult> }) || {};
      if (!done) {
        if (data?.history) {
          const start = data.history[0]?.at;
          const idx = prefix.findIndex(
            (e) => e.at === start && e.text === data.history?.[0]?.text,
          );
          setHistory([
            ...(idx < 0 ? prefix : prefix.slice(0, idx)),
            ...data.history,
          ]);
        } else
          event(
            data?.message || "처리 중단 · 연결 또는 파일 상태를 확인하세요.",
            true,
          );
        setAdvice(
          data?.advice ||
            (data?.message
              ? ""
              : "인터넷 연결과 이미지 크기를 확인하세요. 서버 작업이 진행 중이라면 잠시 후 다시 시도하세요."),
        );
      }
      if (typeof data?.message === "string") {
        setNote(data.message);
        if (status === 401) router.push("/settings");
        return;
      }
      if (done) setNote("파일을 공유할 수 없습니다. 저장 공간을 확인하세요.");
      else if (reading)
        setNote(
          "이미지를 읽지 못했습니다. 기기에 저장된 파일을 다시 선택하세요.",
        );
      else if (status === 413)
        setNote(
          "전송 용량을 초과했습니다. 이미지 크기를 줄여 다시 시도하세요.",
        );
      else if (status)
        setNote(`분석 서버 오류 (${status}). 잠시 후 다시 시도하세요.`);
      else
        setNote(
          "분석 서버에 연결할 수 없습니다. 선택한 이미지는 유지됩니다. 잠시 후 다시 시도하세요.",
        );
    } finally {
      setBusy(false);
    }
  }
  const icon = (
    name: React.ComponentProps<typeof Feather>["name"],
    size = 19,
    color = c.ink,
  ) => <Feather name={name} size={size} color={color} />;
  return (
    <View style={{ flex: 1, backgroundColor: c.night }}>
      <WidgetLink />
      <StatusBar style="light" />
      <KeyboardAwareScrollViewCompat
        key={done ? "live" : "setup"}
        bottomOffset={22}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          alignItems: "center",
          paddingTop: Platform.OS === "web" ? 67 : inset.top + 10,
          paddingBottom: Math.max(inset.bottom, 34),
        }}
      >
        <View style={{ width, gap: 16 }}>
          <View style={s.row}>
            <View style={s.inline}>
              {done ? (
                button("뒤로", clear, icon("arrow-left", 24), s.round)
              ) : (
                <MaterialCommunityIcons
                  name="creation"
                  color={c.lavender}
                  size={29}
                />
              )}
              <Text style={s.brand}>
                {done ? "라이브 아바타" : "Iru Studio"}
              </Text>
            </View>
            {button(
              "사용 안내",
              () => setHelp(true),
              icon("help-circle", 22, c.soft),
              s.round,
            )}
          </View>
          <View style={s.steps}>
            {["외형 설정", "기본 포즈 생성", "라이브 아바타"].map(
              (label, i) => (
                <React.Fragment key={label}>
                  {i > 0 && icon("chevron-right", 14, c.soft)}
                  <Text
                    style={[s.meta, i === (done ? 2 : busy ? 1 : 0) && s.tint]}
                  >
                    {i + 1}. {label}
                  </Text>
                </React.Fragment>
              ),
            )}
          </View>
          <View style={[s.stage, { height }]}>
            {options.backdrop === "custom" ? (
              <Image
                source={{ uri: options.preview }}
                resizeMode="cover"
                style={StyleSheet.absoluteFill}
              />
            ) : options.backdrop !== "studio" ? (
              <View
                style={[
                  StyleSheet.absoluteFill,
                  { backgroundColor: bgColors[options.backdrop] },
                ]}
              />
            ) : (
              <LinearGradient
                colors={[c.base, c.glow, c.base]}
                start={{ x: 0.1, y: 0 }}
                end={{ x: 0.85, y: 1 }}
                style={StyleSheet.absoluteFill}
              />
            )}
            {options.backdrop === "studio" &&
              Array.from({ length: 52 }, (_, i) => (
                <View
                  key={i}
                  style={{
                    position: "absolute",
                    left: `${(i * 37) % 99}%`,
                    top: `${(i * i * 17 + 7) % 100}%`,
                    width: i % 4 ? 2 : 4,
                    aspectRatio: 1,
                    backgroundColor: c.ink,
                    borderRadius: 5,
                    opacity: 0.15 + (i % 5) * 0.09,
                  }}
                />
              ))}
            {!done && (
              <>
                <View
                  style={[
                    s.orbit,
                    { width: width * 0.84, height: width * 0.84 },
                  ]}
                />
                <View
                  style={[
                    s.orbit,
                    { width: width * 0.96, height: width * 0.96 },
                  ]}
                />
                {[0, 1, 2].map((i) => (
                  <MaterialCommunityIcons
                    key={i}
                    name="star-four-points"
                    size={[20, 12, 24][i]}
                    color={c.lavender}
                    style={{
                      position: "absolute",
                      top: ["35%", "42%", "23%"][i] as `${number}%`,
                      left: ["13%", "10%", "81%"][i] as `${number}%`,
                    }}
                  />
                ))}
              </>
            )}
            {done ? (
              <View style={StyleSheet.absoluteFill}>
                <MotionPlayer html={result.model} />
              </View>
            ) : (
              <View style={{ width: w, height: h }}>
                <Image
                  source={display.uri ? { uri: display.uri } : sample}
                  resizeMode="contain"
                  style={{ width: w, height: h }}
                  pointerEvents="none"
                />
                {!done && (
                  <Pressable
                    testID="art"
                    accessibilityLabel="이미지 선택"
                    disabled={busy}
                    style={StyleSheet.absoluteFill}
                    onPress={choose}
                  />
                )}
              </View>
            )}
            {!done && (
              <>
                <View
                  style={[s.badge, { position: "absolute", top: 14, left: 14 }]}
                >
                  <View style={s.dot} />
                  <Text style={s.small}>
                    {art.uri ? "외형 참고" : "샘플 이미지"}
                  </Text>
                </View>
                <View style={{ position: "absolute", bottom: 14, right: 14 }}>
                  {button(
                    "이미지 변경",
                    choose,
                    <>
                      {icon("image", 16)}
                      <Text style={s.small}>이미지 변경</Text>
                    </>,
                    s.badge,
                  )}
                </View>
              </>
            )}
          </View>
          {!!history.length && busy && (
            <GenerationLog entries={history} advice={advice} />
          )}

          {!done ? (
            <>
              <View style={s.row}>
                <Text style={s.meta}>
                  {art.width} × {art.height} px
                </Text>
                {art.uri ? (
                  button(
                    "샘플 복원",
                    () => {
                      setArt({ uri: "", width: 580, height: 661 });
                      setName("Iru");
                      setDescription("");
                      clear();
                    },
                    <Text style={s.tint}>샘플로 복원</Text>,
                    {},
                  )
                ) : (
                  <Text style={s.meta}>이미지 / 최대 8MB</Text>
                )}
              </View>
              <AvatarSetup
                options={options}
                update={updateOptions}
                disabled={busy}
                report={setNote}
              />
              <View style={{ gap: 9 }}>
                <Text style={s.label}>캐릭터 이름</Text>
                <TextInput
                  testID="name"
                  maxLength={80}
                  editable={!busy}
                  style={s.input}
                  value={name}
                  onChangeText={setName}
                  placeholder="이름을 입력하세요"
                  placeholderTextColor={c.soft}
                />
              </View>
              {!locked && (
                <View style={{ gap: 9 }}>
                  <Text style={s.label}>
                    캐릭터 설명 <Text style={s.meta}>선택</Text>
                  </Text>
                  <TextInput
                    multiline
                    testID="description"
                    maxLength={3980}
                    editable={!busy}
                    style={[s.input, { height: 60, textAlignVertical: "top" }]}
                    value={description}
                    onChangeText={setDescription}
                    placeholder="예: 금발, 파란 눈, 초커, 하얀 후드티"
                    placeholderTextColor={c.soft}
                  />
                </View>
              )}
            </>
          ) : (
            <>
              <Text style={s.brand}>{name}</Text>
              <AvatarSelection model={result.model} name={name} />
              <Text style={s.meta}>
                경청·생각·응답 버튼으로 반응을 확인하세요. ZIP에는 실행 파일과
                AI 에이전트 연결 방법이 들어 있습니다.
              </Text>
            </>
          )}
          {done && saved && (
            <Text style={[s.meta, { color: c.accent2 }]}>
              {Platform.OS === "web"
                ? "ZIP 다운로드를 요청했습니다. 브라우저의 다운로드 목록을 확인하세요."
                : "공유 창에서 파일에 저장을 선택하세요."}
            </Text>
          )}
          {!!note && <Text style={[s.meta, { color: c.alert }]}>{note}</Text>}
          {button(
            "다음 단계",
            () => void run(),
            busy ? (
              <>
                <ActivityIndicator color={c.night} />
                <Text style={s.action}>
                  {done
                    ? "저장 중…"
                    : identity && !review
                      ? "정자세 그리는 중…"
                      : "코드 아바타 생성 중…"}
                </Text>
              </>
            ) : (
              <>
                {done ? (
                  icon("download", 20, c.night)
                ) : (
                  <MaterialCommunityIcons
                    name="creation"
                    size={21}
                    color={c.night}
                  />
                )}
                <Text style={s.action}>
                  {done
                    ? "실행 파일 ZIP 저장"
                    : identity
                      ? review
                        ? "눈·입 윤곽 확인하기"
                        : "정자세 만들기 · 유료"
                      : options.complete
                        ? "AI 디자인으로 생성 · 유료 1회"
                        : "코드 아바타 생성"}
                </Text>
                {!done && icon("arrow-right", 19, c.night)}
              </>
            ),
            s.main,
          )}
          {done && identity && review && (
            <Btn
              title="눈·입 윤곽 다시 조정"
              kind="quiet"
              onPress={() => {
                clear();
                setEditing(true);
              }}
            />
          )}
          {done ? (
            <View style={s.row}>
              {!locked &&
                options.scope === "full" &&
                button(
                  "의상 다시 설정",
                  clear,
                  <Text style={s.tint}>의상 다시 설정</Text>,
                  { padding: 10 },
                )}
              {(locked || options.scope !== "full") &&
                button(
                  "처음으로",
                  clear,
                  <Text style={s.tint}>처음으로</Text>,
                  {
                    alignSelf: "center",
                    padding: 10,
                  },
                )}
            </View>
          ) : (
            <Text style={[s.meta, { textAlign: "center" }]}>
              {identity
                ? review
                  ? "확정 단계는 추가 비용이 없습니다"
                  : "Gemini 이미지 편집 비용 발생 · 이후 눈·입을 직접 확정"
                : options.complete
                  ? "이미지 편집 1회 · Replit 크레딧 사용"
                  : "로그인 필요 · 외부 이미지 생성 비용 없음"}
            </Text>
          )}
          {!busy && !!history.length && (
            <GenerationLog entries={history} advice={advice} />
          )}
        </View>
      </KeyboardAwareScrollViewCompat>
      {editing && review && !busy && (
        <PartsEditor
          review={review}
          cost="유료"
          onChange={(parts) => setReview({ ...review, parts })}
          onConfirm={() => void run(review)}
          onRedraw={() => void run(undefined, true)}
          onClose={() => setEditing(false)}
        />
      )}
      <Modal
        visible={help}
        transparent
        animationType="fade"
        onRequestClose={() => setHelp(false)}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: c.dim,
            justifyContent: "center",
            padding: 22,
          }}
        >
          <ScrollView
            style={{
              maxHeight: "80%",
              flexGrow: 0,
              borderRadius: 24,
              backgroundColor: c.surface,
            }}
            contentContainerStyle={{ padding: 22, gap: 18 }}
          >
            <Text style={s.brand}>사용 안내</Text>
            {tips.map((v, i) => (
              <Text key={i} style={[s.meta, { fontSize: 15, lineHeight: 24 }]}>
                {i + 1}. {v}
              </Text>
            ))}
            {button(
              "닫기",
              () => setHelp(false),
              <Text style={s.action}>확인</Text>,
              s.main,
            )}
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}
const s = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  inline: { flexDirection: "row", alignItems: "center", gap: 9 },
  round: {
    alignItems: "center",
    justifyContent: "center",
    height: 38,
    width: 38,
    borderRadius: 20,
    backgroundColor: c.surface,
  },
  steps: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 4,
  },
  brand: { color: c.ink, fontSize: 24, fontWeight: "700", letterSpacing: -0.9 },
  stage: {
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    borderWidth: 1,
    borderColor: c.glow,
  },
  orbit: {
    position: "absolute",
    borderRadius: 500,
    borderColor: c.lavender,
    opacity: 0.2,
    borderWidth: 1,
    top: "10%",
  },
  dot: { width: 6, height: 6, borderRadius: 4, backgroundColor: c.accent2 },
  badge: {
    flexDirection: "row",
    gap: 7,
    alignItems: "center",
    backgroundColor: c.dim,
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 21,
  },
  small: { color: c.ink, fontWeight: "600", fontSize: 13 },
  meta: { fontSize: 13, color: c.soft, lineHeight: 20 },
  tint: { color: c.lavender, fontWeight: "600" },
  label: { fontSize: 15, color: c.ink, fontWeight: "600" },
  input: {
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: c.line,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
    color: c.ink,
    fontSize: 16,
  },
  chip: {
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: c.line,
    backgroundColor: c.surface,
    borderRadius: 14,
  },
  main: {
    marginTop: 4,
    backgroundColor: c.lavender,
    borderRadius: 17,
    flexDirection: "row",
    gap: 10,
    justifyContent: "center",
    alignItems: "center",
    height: 56,
  },
  action: { fontWeight: "700", fontSize: 17, color: c.night },
});
