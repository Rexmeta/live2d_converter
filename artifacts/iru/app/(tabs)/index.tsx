import { MotionPlayer } from "@/components/MotionPlayer";
import { RestorePanel, firstLook } from "@/components/RestorePanel";
import { RemixDraft } from "@/components/remixDraft";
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
import {
  getPuppetJob,
  useMakePuppet,
  type PuppetResult,
  type PuppetResultHistoryItem as Entry,
} from "@workspace/api-client-react";
import { useAuth } from "@clerk/expo";
import { useRouter } from "expo-router";
import { KeyboardAwareScrollViewCompat } from "@/components/KeyboardAwareScrollViewCompat";
import { readArt, sample, saveCard } from "@/components/studioFiles";
import { Puppet } from "@/components/Puppet";
import colors from "@/constants/colors";
import { labels, issue, reviewPart, move } from "@/components/landmarks";
import { LandmarkSurface } from "@/components/LandmarkSurface";

const c = colors.light;
const styles = [
  [
    "local",
    "코드 복원",
    "원본 픽셀에서 눈·입·머리카락을 분리하고 빈 곳을 주변 색으로 채웁니다. 정면 일러스트에 적합하며 사진 밖의 의상은 새로 그리지 않습니다.",
  ],
  [
    "auto",
    "간편 작화",
    "사진이나 사물도 정해진 도형으로 재해석합니다. 원본과 다른 캐릭터가 될 수 있어요.",
  ],
  [
    "faithful",
    "AI 복원",
    "원본에서 눈·얼굴·머리카락을 분할하고, 가려지거나 잘린 부분만 파츠별로 보완합니다. 원본과 비교한 뒤 모델을 만드세요.",
  ],
  [
    "mascot",
    "마스코트",
    "소재의 색과 형태를 활용해 큰 눈과 둥근 얼굴의 마스코트로 재해석합니다.",
  ],
] as const;
const tips = [
  "PNG, JPG, WebP, GIF, BMP, TIFF, AVIF를 지원합니다. 움직이는 이미지는 첫 장을 사용합니다. 여러 대상이 있으면 중앙의 주요 대상 하나를 참고합니다.",
  "코드 복원은 서버에서 처리하며 Gemini 키가 필요 없습니다. AI 복원에서는 영역 분할 후 필요한 파츠만 선택해 복원합니다. 간편 작화에서는 Gemini가 원본의 색과 형태를 설계하면 각 파츠를 빈 투명 레이어에 그립니다. 추가 채색은 선택한 파츠만 개별 요청하며 윤곽이 맞지 않으면 기본 작화를 유지합니다.",
  "파츠 합성본에서 눈과 입, 턱 위치를 확인하세요. 점을 드래그하거나 원하는 위치를 누르세요. 눈 크기는 양쪽에 적용됩니다.",
  "파츠 조립에는 추가 이미지 요청이 없습니다. 파츠 합성본은 서버에서 최대 1시간 보관합니다. AI 모드에서 새로 그리면 비용이 발생합니다.",
  "코드 모션 ZIP은 압축을 풀고 index.html을 엽니다. 음성 반응은 단어 해석이 아닌 소리의 리듬과 음높이를 이용합니다. 호환 모드에서는 AIRI나 Live2D ZIP을 저장합니다.",
];
export default function Studio() {
  const { draft, setDraft } = React.useContext(RemixDraft);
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
    [points, setPoints] = useState<number[]>([]),
    [active, setActive] = useState(0),
    [busy, setBusy] = useState(false),
    [result, setResult] = useState<{
      zip: string;
      model: string;
      packId?: string;
      sourcesZip?: string;
      interactive?: boolean;
    }>({ zip: "", model: "" });
  const [crop, setCrop] = useState<{
    uri: string;
    width: number;
    height: number;
  }>();
  const [initial, setInitial] = useState<number[]>([]);
  const [review, setReview] = useState("");
  const [saved, setSaved] = useState(false);
  const [history, setHistory] = useState<Entry[]>([]);
  const [advice, setAdvice] = useState("");
  const [styleIndex, setStyleIndex] = useState(0);
  const local = styleIndex === 0;
  const changed = local && points.some((v, i) => initial[i] !== v);
  const faithful = styleIndex === 2;
  const [session, setSession] = useState<PuppetResult>();
  const [selection, select] = useState<number[]>([]);
  const pending = !!session?.missingSlots?.length;
  const hasPaint = !!session?.partThumbs?.some(Boolean);
  const [masterId, setMasterId] = useState("");
  const [details, setDetails] = useState<number[]>([]);
  const [interactive, setInteractive] = useState(true);
  const [automatic, setAutomatic] = useState(true);
  React.useEffect(
    () => () => {
      if (Platform.OS === "web" && art.uri.startsWith("blob:"))
        URL.revokeObjectURL(art.uri);
    },
    [art.uri],
  );
  const request = useMakePuppet();
  const stage = result.zip ? 2 : points.length ? 1 : 0;
  const problem = stage === 1 ? issue(points) : "";
  const width = Math.min(screen.width, 490) - 40;
  const height =
    stage === 2 && result.interactive
      ? 680
      : stage
        ? Math.min(425, screen.height * 0.47)
        : Math.min(390, Math.max(260, screen.height * 0.395));
  const display = stage && crop && (!session || hasPaint) ? crop : art;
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
        disabled={busy || (id === "다음 단계" && !!problem)}
        testID={id}
        onPress={onPress}
        style={({ pressed }) => [style, pressed && { opacity: 0.65 }]}
      >
        {content}
      </Pressable>
    );
  }
  const clear = () => {
    setSession(undefined);
    select([]);
    setInitial([]);
    setReview("");
    setHistory([]);
    setAdvice("");
    setMasterId("");
    setNote("");
    setCrop(undefined);
    setSaved(false);
    setPoints([]);
    setActive(0);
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
  async function run(
    modelOnly = false,
    sources = false,
    paint = false,
    redrawOnly = false,
  ) {
    if (!paint && (problem || (pending && stage === 1))) return;
    if (!name.trim()) {
      setNote("캐릭터 이름을 입력하세요.");
      return;
    }
    if (stage !== 2 && !isSignedIn) {
      setNote(
        local
          ? "내 파츠를 저장하려면 로그인하세요. Gemini 키는 필요 없습니다."
          : "모델을 만들려면 로그인하고 Gemini API 키를 등록하세요.",
      );
      router.push("/settings");
      return;
    }
    setNote("");
    setBusy(true);
    let reading = stage !== 2;
    let prefix: Entry[] = stage ? history : [];
    const event = (text: string, warning = false) => {
      prefix = [...prefix, { at: Date.now(), text, warning }];
      setHistory(prefix);
    };
    if (stage !== 2) {
      setAdvice("");
      event(
        paint
          ? `선택한 파츠 ${selection.length}개 복원 요청`
          : stage
            ? "기준점 적용"
            : `원본 분석 · ${styles[styleIndex][1]}`,
      );
    }
    try {
      if (stage === 2) {
        await saveCard(
          sources ? result.sourcesZip! : modelOnly ? result.model : result.zip,
          `${name.trim()}-${sources ? "Layers" : result.interactive ? "Iru-Motion" : modelOnly ? "Live2D" : "AIRI"}`,
        );
        setSaved(true);
        return;
      }
      const image = stage ? "" : await readArt(art.uri, art.file);
      reading = false;
      if (!stage && (!image || image.length > 11500000)) {
        setNote("8MB 이하 이미지를 선택하세요.");
        return;
      }
      const submit = (positions: number[], sourceId = masterId) =>
        request.mutateAsync({
          data: {
            image: sourceId ? "" : image,
            masterId: sourceId || undefined,
            repair: paint || !sourceId || changed,
            redrawOnly,
            detailSlots: paint
              ? selection
              : sourceId || faithful
                ? []
                : details,
            interactive,
            drawingStyle: styles[styleIndex][0],
            name: name.trim(),
            description,
            points: positions,
          },
        });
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
      let data = await settle(await submit(paint ? [] : points));
      if (
        (!stage || paint || changed) &&
        data?.points?.length === 11 &&
        data.preview &&
        data.width &&
        data.height
      ) {
        if (!data.masterId) throw new Error("Missing master");
        setMasterId(data.masterId);
        if (data.availableSlots) {
          setSession(data);
          select(
            paint
              ? []
              : firstLook.filter((i) => data.missingSlots?.includes(i)),
          );
        }
        setCrop({
          uri: "data:image/png;base64," + data.preview,
          width: data.width,
          height: data.height,
        });
        setInitial(data.points);
        setActive(reviewPart(data.message));
        setReview(data.review ? data.message.split(".")[0] : "");
        setPoints(paint ? points : data.points);
        if (
          !local &&
          !faithful &&
          automatic &&
          !data.review &&
          !issue(data.points)
        )
          data = await settle(await submit(data.points, data.masterId));
      }
      if (!Array.isArray(data?.points) || typeof data.message !== "string") {
        setNote(
          "분석 서버의 응답을 읽지 못했습니다. 앱을 새로고침한 뒤 다시 시도하세요.",
        );
        return;
      }
      setNote(data.preview ? "" : data.message);
      if (data.zip && data.model) {
        setResult(data);
        setSaved(false);
      } else if (!paint && data.points.length) setPoints(data.points);
      if (Platform.OS !== "web") void Haptics.selectionAsync().catch(() => {});
    } catch (error) {
      const { status, data } =
        (error as { status?: number; data?: Partial<PuppetResult> }) || {};
      if (stage !== 2) {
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
        if (status === 401 || status === 428) router.push("/settings");
        return;
      }
      if (stage === 2)
        setNote("파일을 공유할 수 없습니다. 저장 공간을 확인하세요.");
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
  function adjust(p: number[], index: number) {
    setPoints(p);
    setActive(index);
    setAdvice("");
    setNote("");
    setReview("");
  }
  function nudge(dx: number, dy: number) {
    adjust(
      move(
        points,
        { index: active, dx: 0, dy: 0 },
        points[2 * active] + dx / display.width,
        points[2 * active + 1] + dy / display.height,
      ),
      active,
    );
  }
  function resize(delta: number) {
    const p = [...points],
      k = 8 + Math.max(0, active - 1);
    p[k] = Math.min(k === 10 ? 0.95 : 0.48, Math.max(0.01, p[k] + delta));
    adjust(p, active);
  }
  const icon = (
    name: React.ComponentProps<typeof Feather>["name"],
    size = 19,
    color = c.ink,
  ) => <Feather name={name} size={size} color={color} />;
  return (
    <View style={{ flex: 1, backgroundColor: c.night }}>
      <StatusBar style="light" />
      <KeyboardAwareScrollViewCompat
        key={stage}
        bottomOffset={22}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          alignItems: "center",
          paddingTop: Platform.OS === "web" ? 20 : inset.top + 10,
          paddingBottom: Math.max(inset.bottom, 34),
        }}
      >
        <View style={{ width, gap: 16 }}>
          <View style={s.row}>
            <View style={s.inline}>
              {stage ? (
                button(
                  "뒤로",
                  () => {
                    if (stage === 2) {
                      setResult({ zip: "", model: "" });
                      setNote("");
                    } else clear();
                  },
                  icon("arrow-left", 24),
                  s.round,
                )
              ) : (
                <MaterialCommunityIcons
                  name="creation"
                  color={c.lavender}
                  size={29}
                />
              )}
              <Text style={s.brand}>
                {
                  [
                    "Iru Studio",
                    busy ? "모델 생성 중" : pending ? "원본 복원" : "파츠 보정",
                    "모델 미리보기",
                  ][stage]
                }
              </Text>
            </View>
            {button(
              "사용 안내",
              () => setHelp(true),
              icon("help-circle", 22, c.soft),
              s.round,
            )}
          </View>
          {draft && (
            <View
              style={{
                backgroundColor: c.base,
                borderRadius: 16,
                padding: 16,
                gap: 12,
              }}
            >
              <Text style={s.tint}>새 참고 그림 · {draft.name}</Text>
              <Image
                resizeMode="contain"
                style={{ height: 118, width: "100%" }}
                source={{ uri: draft.uri }}
              />
              <Text style={s.meta}>
                적용하면 현재 작업이 교체돼요. 필요한 ZIP은 먼저 저장하세요.
                코드 복원은 Gemini를 사용하지 않아요.
              </Text>
              <View style={s.row}>
                {button(
                  "참고 그림 적용",
                  () => {
                    clear();
                    setName(draft.name);
                    setDescription(draft.description);
                    setArt({
                      uri: draft.uri,
                      width: draft.width,
                      height: draft.height,
                    });
                    setDraft(undefined);
                  },
                  <Text style={s.tint}>참고 그림 적용</Text>,
                  { padding: 10 },
                )}
                {button(
                  "취소",
                  () => setDraft(undefined),
                  <Text style={s.small}>취소</Text>,
                  { padding: 10 },
                )}
              </View>
            </View>
          )}
          {stage !== 1 &&
            button(
              "파츠 조합 열기",
              () =>
                router.push({
                  pathname: "/library",
                  params: {
                    source: result.packId || "",
                    visit: String(Date.now()),
                  },
                }),
              <>
                <Feather name="layers" size={20} color={c.accent2} />
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={s.tint}>
                    {result.packId
                      ? "이 캐릭터로 새 조합 만들기"
                      : "파츠 라이브러리 · 조합 마법사"}
                  </Text>
                  <Text style={s.meta}>
                    {result.packId
                      ? "독립 파츠 저장 완료 · 다른 캐릭터와 섞어 보세요"
                      : "생성한 파츠는 내 계정에 자동 저장돼요"}
                  </Text>
                </View>
                {icon("chevron-right", 18, c.soft)}
              </>,
              {
                backgroundColor: c.base,
                padding: 14,
                borderRadius: 16,
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
              },
            )}
          <View style={s.steps}>
            {["이미지 선택", "파츠 보정", "모델 저장"].map((label, i) => (
              <React.Fragment key={label}>
                {i > 0 && icon("chevron-right", 14, c.soft)}
                <Text style={[s.meta, i === stage && s.tint]}>
                  {i + 1}.{" "}
                  {i === 1 && stage === 1 && busy ? "모델 생성" : label}
                </Text>
              </React.Fragment>
            ))}
          </View>
          <View style={[s.stage, { height }]}>
            <LinearGradient
              colors={[c.base, c.glow, c.base]}
              start={{ x: 0.1, y: 0 }}
              end={{ x: 0.85, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
            {Array.from({ length: 52 }, (_, i) => (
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
            {!stage && (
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
            {stage === 2 ? (
              <View style={StyleSheet.absoluteFill}>
                {result.interactive ? (
                  <MotionPlayer html={result.model} />
                ) : (
                  <Puppet model={result.model} />
                )}
              </View>
            ) : (
              <View style={{ width: w, height: h }}>
                <Image
                  source={display.uri ? { uri: display.uri } : sample}
                  resizeMode="contain"
                  style={{ width: w, height: h }}
                  pointerEvents="none"
                />
                {stage === 1 &&
                  !pending &&
                  labels.map((title, i) => {
                    const r = points[8 + Math.max(0, i - 1)] * w,
                      t = r * [0.85, 0.85, 0.8, 1.23][i],
                      x = points[i * 2] * w,
                      y = points[i * 2 + 1] * h;
                    return (
                      <View
                        key={title}
                        pointerEvents="none"
                        style={{ position: "absolute", left: x, top: y }}
                      >
                        <View
                          style={{
                            position: "absolute",
                            width: 2 * r,
                            height: 2 * t,
                            left: -r,
                            top: i === 3 ? -t - 1.2 * r : -t,
                            borderRadius: 999,
                            borderColor: i === active ? c.accent2 : c.lavender,
                            borderWidth: i === active ? 2 : 1,
                          }}
                        />
                        <View
                          style={{
                            width: 12,
                            height: 12,
                            margin: -6,
                            borderColor: c.night,
                            borderWidth: 2,
                            backgroundColor:
                              i === active ? c.accent2 : c.lavender,
                            borderRadius: 9,
                          }}
                        />
                      </View>
                    );
                  })}
                {stage === 1 && !pending && !busy && (
                  <LandmarkSurface
                    width={w}
                    height={h}
                    points={points}
                    active={active}
                    onChange={adjust}
                  />
                )}
                {!stage && (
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
            {!stage && (
              <>
                <View
                  style={[s.badge, { position: "absolute", top: 14, left: 14 }]}
                >
                  <View style={s.dot} />
                  <Text style={s.small}>
                    {art.uri ? "원본" : "샘플 이미지"}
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

          {stage === 1 && session && !busy && (
            <RestorePanel
              source={art.uri ? { uri: art.uri } : sample}
              session={session}
              selection={selection}
              select={select}
              paint={(redraw) => run(false, false, true, redraw)}
            />
          )}
          {stage === 1 && pending && !busy ? null : !stage ? (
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
              <View style={{ gap: 9 }}>
                <Text style={s.label}>
                  캐릭터 설명 <Text style={s.meta}>선택</Text>
                </Text>
                <TextInput
                  multiline
                  testID="description"
                  maxLength={4000}
                  editable={!busy}
                  style={[s.input, { height: 60, textAlignVertical: "top" }]}
                  value={description}
                  onChangeText={setDescription}
                  placeholder="성격이나 말투를 적어주세요"
                  placeholderTextColor={c.soft}
                />
              </View>
            </>
          ) : stage === 1 && busy ? (
            <Text style={s.meta}>
              생성 기록에서 파츠별 진행 상황을 확인하세요.
            </Text>
          ) : stage === 1 ? (
            <>
              <View style={s.row}>
                <Text style={s.label}>
                  {masterId ? "파츠 합성본" : "원본"} · 기준점 확인
                </Text>
                {button(
                  "초기화",
                  () => adjust(initial, reviewPart(review)),
                  <Text style={s.tint}>위치 초기화</Text>,
                  { padding: 6 },
                )}
              </View>
              {local && (
                <View style={{ gap: 8 }}>
                  <Text style={s.meta}>
                    원본과 복원 결과를 비교하세요. 눈과 입 크기나 위치를 바꾸면
                    원본을 다시 분석합니다. 머리카락과 장식 경계는 추정값입니다.
                  </Text>
                  <View style={s.row}>
                    {[
                      art.uri ? { uri: art.uri } : sample,
                      { uri: crop?.uri },
                      {
                        uri:
                          "data:image/jpeg;base64," +
                          [...history]
                            .reverse()
                            .find(
                              (e) => e.text.startsWith("눈 감기") && e.image,
                            )?.image,
                      },
                    ].map((source, i) => (
                      <View key={i} style={{ width: "32%", gap: 6 }}>
                        <Image
                          resizeMode="contain"
                          style={{
                            width: "100%",
                            height: 120,
                            borderRadius: 8,
                            backgroundColor: c.surface,
                          }}
                          source={source}
                        />
                        <Text style={[s.meta, { textAlign: "center" }]}>
                          {["원본", "복원 · 발음", "눈 감기"][i]}
                        </Text>
                      </View>
                    ))}
                  </View>
                </View>
              )}
              {!!review && !session && (
                <Text style={[s.meta, { color: c.accent2 }]}>
                  {review} · 표시된 위치가 맞으면 바로 생성해도 됩니다.
                </Text>
              )}
              <View pointerEvents={busy ? "none" : "auto"} style={s.row}>
                {labels.map((l, i) =>
                  button(
                    l,
                    () => setActive(i),
                    <Text
                      style={[s.small, active === i && { color: c.accent2 }]}
                    >
                      {l}
                    </Text>,
                    [s.chip, active === i && { borderColor: c.accent2 }],
                  ),
                )}
              </View>
              <Text style={s.meta}>
                {labels[active]} 점을 드래그하거나 원하는 위치를 누르세요. 다른
                점을 잡으면 선택이 바뀝니다.
              </Text>
              <View style={s.row}>
                <Text style={s.meta}>1px 이동</Text>
                <View style={s.inline}>
                  {button(
                    "왼쪽 이동",
                    () => nudge(-1, 0),
                    icon("arrow-left", 18),
                    s.round,
                  )}
                  {button(
                    "위로 이동",
                    () => nudge(0, -1),
                    icon("arrow-up", 18),
                    s.round,
                  )}
                  {button(
                    "아래로 이동",
                    () => nudge(0, 1),
                    icon("arrow-down", 18),
                    s.round,
                  )}
                  {button(
                    "오른쪽 이동",
                    () => nudge(1, 0),
                    icon("arrow-right", 18),
                    s.round,
                  )}
                </View>
              </View>
              <View style={s.row}>
                <Text style={s.label}>
                  {active === 3 ? "얼굴" : active < 2 ? "양쪽 눈" : "입"} 영역
                  크기
                </Text>
                <View style={s.inline}>
                  {button("작게", () => resize(-0.005), icon("minus"), s.round)}
                  <Text style={s.small}>
                    {Math.round(
                      points[8 + Math.max(0, active - 1)] * display.width * 2,
                    )}{" "}
                    px
                  </Text>
                  {button("크게", () => resize(0.005), icon("plus"), s.round)}
                </View>
              </View>
            </>
          ) : (
            <>
              <Text style={s.brand}>{name}</Text>
              <Text style={s.meta}>
                {result.interactive
                  ? "ZIP을 풀고 index.html을 브라우저에서 여세요. 마이크 사용이 제한된 경우 음성 파일을 선택하세요. 제어 코드와 레이어 데이터도 포함됩니다."
                  : "AIRI에서는 AIRI ZIP을, Live2D 모델만 추가할 때는 Live2D ZIP을 선택하세요."}
              </Text>
            </>
          )}
          {!stage && (
            <View style={{ gap: 9 }}>
              <Text style={s.label}>캐릭터 설계 방식</Text>
              <View style={[s.inline, { flexWrap: "wrap" }]}>
                {styles.map(([, label], i) =>
                  button(
                    label,
                    () => setStyleIndex(i),
                    <Text style={[s.small, styleIndex === i && s.tint]}>
                      {label}
                    </Text>,
                    [s.chip, styleIndex === i && { borderColor: c.lavender }],
                  ),
                )}
              </View>
              <Text style={s.meta}>{styles[styleIndex][2]}</Text>
              {!local && !faithful && (
                <>
                  {" "}
                  <Text style={[s.label, { marginTop: 10 }]}>
                    파츠별 정밀 채색 · 선택
                  </Text>
                  <Text style={s.meta}>
                    기본 작화에서도 각 파츠를 따로 그립니다. 질감과 명암을 더할
                    파츠만 선택하세요.
                  </Text>
                  <View style={[s.inline, { flexWrap: "wrap" }]}>
                    {[
                      "의상",
                      "앞머리",
                      "왼쪽 옆머리",
                      "오른쪽 옆머리",
                      "왼쪽 뒷머리",
                      "오른쪽 뒷머리",
                      "머리 장식",
                    ].map((label, i) => {
                      const id = [3, 5, 6, 7, 8, 9, 10][i],
                        selected = details.includes(id);
                      return button(
                        label,
                        () =>
                          setDetails((prev) =>
                            prev.includes(id)
                              ? prev.filter((k) => k !== id)
                              : [...prev, id],
                          ),
                        <Text style={[s.small, selected && s.tint]}>
                          {selected ? "✓ " : ""}
                          {label}
                        </Text>,
                        [s.chip, selected && { borderColor: c.lavender }],
                      );
                    })}
                  </View>
                  <Text style={s.meta}>
                    추가 이미지 요청 최대 {details.length}회 · 없는 파츠는
                    건너뜁니다. 검사에서 제외된 채색에도 비용이 발생할 수
                    있습니다.
                  </Text>
                </>
              )}
            </View>
          )}
          {stage !== 2 && !pending && !busy && (
            <View style={{ gap: 9 }}>
              <Text style={s.label}>애니메이션 엔진</Text>
              <View style={[s.inline, { flexWrap: "wrap" }]}>
                {["코드 모션", "Live2D 호환"].map((title, i) =>
                  button(
                    title,
                    () => setInteractive(i === 0),
                    <Text
                      style={[s.small, interactive === (i === 0) && s.tint]}
                    >
                      {title}
                    </Text>,
                    [
                      s.chip,
                      interactive === (i === 0) && { borderColor: c.lavender },
                    ],
                  ),
                )}
              </View>
              <Text style={s.meta}>
                {interactive
                  ? "터치와 음성에 반응하는 독립 실행 캐릭터입니다. 시선·표정·고개·어깨를 제어하고 동작을 기록할 수 있어요."
                  : "기존 AIRI 카드와 Live2D 모델 ZIP을 만듭니다."}
              </Text>
            </View>
          )}
          {!stage &&
            !local &&
            !faithful &&
            button(
              "자동 생성 전 파츠 보정",
              () => setAutomatic(!automatic),
              <View style={s.inline}>
                {icon(automatic ? "square" : "check-square", 18, c.lavender)}
                <Text style={s.small}>생성 전에 파츠 위치 직접 보정</Text>
              </View>,
              { paddingVertical: 4 },
            )}
          {stage === 2 &&
            result.sourcesZip &&
            button(
              "파츠 원본 저장",
              () => run(false, true),
              <Text style={s.tint}>파츠 원본 저장 · PSD + 투명 PNG</Text>,
              s.chip,
            )}
          {stage === 2 && saved && (
            <Text style={[s.meta, { color: c.accent2 }]}>
              {Platform.OS === "web"
                ? "ZIP 다운로드를 요청했습니다. 브라우저의 다운로드 목록을 확인하세요."
                : "공유 창에서 파일에 저장을 선택하세요."}
            </Text>
          )}
          {!!problem && (
            <Text
              accessibilityRole="alert"
              style={[s.meta, { color: c.alert }]}
            >
              {problem}
            </Text>
          )}
          {!!note && <Text style={[s.meta, { color: c.alert }]}>{note}</Text>}
          {(!pending || busy) &&
            button(
              "다음 단계",
              () => run(),
              busy ? (
                <>
                  <ActivityIndicator color={c.night} />
                  <Text style={s.action}>
                    {
                      [
                        "이미지 처리 중…",
                        pending ? "파츠 복원 중…" : "모델 생성 및 검사 중…",
                        "저장 중…",
                      ][stage]
                    }
                  </Text>
                </>
              ) : (
                <>
                  {stage === 2 ? (
                    icon("download", 20, c.night)
                  ) : (
                    <MaterialCommunityIcons
                      name="creation"
                      size={21}
                      color={c.night}
                    />
                  )}
                  <Text style={s.action}>
                    {
                      [
                        local
                          ? "코드로 원본 복원"
                          : faithful
                            ? "원본 분석 및 영역 분할"
                            : automatic
                              ? interactive
                                ? "코드 모션 자동 생성"
                                : "Live2D 자동 생성"
                              : "파츠 그리기",
                        problem
                          ? "기준점을 확인하세요"
                          : changed
                            ? "수정한 위치로 다시 복원"
                            : interactive
                              ? "이 위치로 코드 모션 만들기"
                              : session
                                ? "합성본 승인 · 모델 생성"
                                : "이 위치로 모델 생성",
                        result.interactive
                          ? "코드 모션 ZIP 저장"
                          : Platform.OS === "web"
                            ? "AIRI ZIP 다운로드"
                            : "AIRI ZIP 저장 및 공유",
                      ][stage]
                    }
                  </Text>
                  {stage !== 2 && icon("arrow-right", 19, c.night)}
                </>
              ),
              [s.main, problem ? { opacity: 0.45 } : null],
            )}
          {stage === 2 ? (
            <View style={s.row}>
              {!result.interactive &&
                button(
                  "모델 ZIP",
                  () => run(true),
                  <Text style={s.tint}>Live2D ZIP만 저장</Text>,
                  { padding: 10 },
                )}
              {button("처음으로", clear, <Text style={s.tint}>처음으로</Text>, {
                alignSelf: "center",
                padding: 10,
              })}
            </View>
          ) : (
            <Text style={[s.meta, { textAlign: "center" }]}>
              {stage
                ? "1시간 동안 위치 조정과 모델 조립은 추가 이미지 비용이 없습니다."
                : local
                  ? "로그인 필요 · Gemini 키와 외부 이미지 생성 비용 없음"
                  : faithful
                    ? "Gemini 분석 1회 · 이미지 생성은 다음 단계에서 직접 선택합니다."
                    : "Gemini 설계 1회 + 선택한 파츠별 추가 채색 비용이 발생합니다."}
            </Text>
          )}
          {!busy && !!history.length && (
            <GenerationLog entries={history} advice={advice} />
          )}
        </View>
      </KeyboardAwareScrollViewCompat>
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
