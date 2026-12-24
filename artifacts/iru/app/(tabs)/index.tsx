import { AvatarSetup, defaults, bgColors } from "@/components/AvatarSetup";
import { MotionPlayer } from "@/components/MotionPlayer";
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
import colors from "@/constants/colors";
import { labels, issue, reviewPart, move } from "@/components/landmarks";
import { LandmarkSurface } from "@/components/LandmarkSurface";

const c = colors.light;
const tips = [
  "PNG, JPG, WebP, GIF, BMP, TIFF, AVIF를 지원합니다. 움직이는 이미지는 첫 장을 사용합니다. 여러 명이라면 한 명만 남도록 잘라 주세요.",
  "한 명의 정면 사진이나 그림을 선택하세요. 범위와 화풍을 설정하고 배경이 제거된 캐릭터를 확인합니다. AI 완성만 별도 비용이 발생합니다.",
  "파츠 합성본에서 눈과 입, 턱 위치를 확인하세요. 점을 드래그하거나 원하는 위치를 누르세요. 눈 크기는 양쪽에 적용됩니다.",
  "복원한 파츠는 1시간 동안 조정할 수 있습니다. ZIP을 풀고 index.html을 열면 카메라와 음성을 제어할 수 있습니다.",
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
  const changed = points.some((v, i) => initial[i] !== v);
  const [options, updateOptions] = useState(defaults);
  const [character, setCharacter] = useState<{
    uri: string;
    width: number;
    height: number;
    id: string;
  }>();
  const [masterId, setMasterId] = useState("");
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
    stage === 2
      ? 680
      : stage
        ? Math.min(425, screen.height * 0.47)
        : Math.min(390, Math.max(260, screen.height * 0.395));
  const checking = !stage && !!character;
  const display = stage && crop ? crop : (character ?? art);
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
    setCharacter(undefined);
    updateOptions((o) => ({ ...o, complete: false }));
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
  async function run(sources = false) {
    if (problem) return;
    if (!name.trim()) {
      setNote("캐릭터 이름을 입력하세요.");
      return;
    }
    if (stage !== 2 && !isSignedIn) {
      setNote("내 파츠를 저장하려면 로그인하세요.");
      router.push("/settings");
      return;
    }
    setNote("");
    setBusy(true);
    let reading = stage !== 2;
    let prefix: Entry[] = stage || checking ? history : [];
    const event = (text: string, warning = false) => {
      prefix = [...prefix, { at: Date.now(), text, warning }];
      setHistory(prefix);
    };
    if (stage !== 2) {
      setAdvice("");
      event(
        stage
          ? "기준점 적용"
          : checking
            ? "완성 캐릭터 승인"
            : "배경 제거 요청",
      );
    }
    try {
      if (stage === 2) {
        await saveCard(
          sources ? result.sourcesZip! : result.zip,
          `${name.trim()}-${sources ? "Layers" : "Iru-Scene"}`,
        );
        setSaved(true);
        return;
      }
      const image = stage || checking ? "" : await readArt(art.uri, art.file);
      reading = false;
      if (!stage && !checking && (!image || image.length > 11500000)) {
        setNote("8MB 이하 이미지를 선택하세요.");
        return;
      }
      const submit = (positions: number[], sourceId = masterId) =>
        request.mutateAsync({
          data: {
            scope: options.scope,
            style: options.style,
            complete: !sourceId && options.complete,
            volume: options.volume,
            backdrop: options.backdrop,
            scenery:
              stage === 1 && !changed && options.backdrop === "custom"
                ? options.scenery
                : undefined,
            image: sourceId ? "" : image,
            masterId: sourceId || undefined,
            repair: !sourceId || changed,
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
      const data = await settle(await submit(points));
      if (
        data.prepared &&
        data.preview &&
        data.width &&
        data.height &&
        data.masterId
      ) {
        setCharacter({
          uri: "data:image/png;base64," + data.preview,
          width: data.width,
          height: data.height,
          id: data.masterId,
        });
        setMasterId(data.masterId);
        return;
      }
      if (
        (!stage || changed) &&
        data?.points?.length === 11 &&
        data.preview &&
        data.width &&
        data.height
      ) {
        if (!data.masterId) throw new Error("Missing master");
        setMasterId(data.masterId);
        setCrop({
          uri: "data:image/png;base64," + data.preview,
          width: data.width,
          height: data.height,
        });
        setInitial(data.points);
        setActive(reviewPart(data.message));
        setReview(data.review ? data.message.split(".")[0] : "");
        setPoints(data.points);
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
      } else if (data.points.length) setPoints(data.points);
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
        if (status === 401) router.push("/settings");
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
        key={checking ? "character" : stage}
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
              {stage || checking ? (
                button(
                  "뒤로",
                  () => {
                    if (stage === 2) {
                      setResult({ zip: "", model: "" });
                      setNote("");
                    } else if (stage === 1 && character) {
                      setPoints([]);
                      setCrop(undefined);
                      setMasterId(character.id);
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
                    checking ? "캐릭터 확인" : "Iru Studio",
                    busy ? "장면 생성 중" : "파츠 보정",
                    "장면 미리보기",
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
          {!checking &&
            stage !== 1 &&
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
            {["설정", "캐릭터", "보정", "아바타"].map((label, i) => (
              <React.Fragment key={label}>
                {i > 0 && icon("chevron-right", 14, c.soft)}
                <Text
                  style={[
                    s.meta,
                    i === (checking ? 1 : stage ? stage + 1 : 0) && s.tint,
                  ]}
                >
                  {i + 1}. {label}
                </Text>
              </React.Fragment>
            ))}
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
            {!stage && !checking && (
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
                {stage === 1 &&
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
                {stage === 1 && !busy && (
                  <LandmarkSurface
                    width={w}
                    height={h}
                    points={points}
                    active={active}
                    onChange={adjust}
                  />
                )}
                {!stage && !checking && (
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
            {!stage && !checking && (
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

          {checking ? (
            <>
              <Text style={s.label}>이 캐릭터로 라이브 아바타를 만들까요?</Text>
              <Text style={s.meta}>
                머리카락과 옷의 경계, 신체 범위를 확인하세요. 배경은 별도
                레이어이며 캐릭터에 합쳐지지 않습니다.
              </Text>
              {button(
                "설정 변경",
                clear,
                <Text style={s.tint}>범위와 스타일 다시 선택</Text>,
                s.chip,
              )}
            </>
          ) : !stage ? (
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
                  placeholder="의상이나 소품 등 원하는 특징을 적어주세요"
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
              {
                <View style={{ gap: 8 }}>
                  <Text style={s.meta}>
                    원본과 복원 결과를 비교하세요. 눈과 입 크기나 위치를 바꾸면
                    원본을 다시 분석합니다. 머리카락과 장식 경계는 추정값입니다.
                  </Text>
                  <View style={s.row}>
                    {[
                      character
                        ? { uri: character.uri }
                        : art.uri
                          ? { uri: art.uri }
                          : sample,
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
                          {["캐릭터", "복원 · 발음", "눈 감기"][i]}
                        </Text>
                      </View>
                    ))}
                  </View>
                </View>
              }
              {!!review && (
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
                ZIP을 풀고 index.html을 여세요. 카메라로 구도를 조정하고 음성
                탭에서 마이크나 파일을 연결할 수 있어요.
              </Text>
            </>
          )}
          {(checking || stage === 1) && !busy && (
            <AvatarSetup
              sceneOnly
              options={options}
              update={updateOptions}
              disabled={busy}
              report={setNote}
            />
          )}
          {stage === 2 &&
            result.sourcesZip &&
            button(
              "파츠 원본 저장",
              () => run(true),
              <Text style={s.tint}>파츠 원본 저장 · 좌표 + 투명 PNG</Text>,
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
          {button(
            "다음 단계",
            () => run(),
            busy ? (
              <>
                <ActivityIndicator color={c.night} />
                <Text style={s.action}>
                  {["이미지 처리 중…", "장면 만드는 중…", "저장 중…"][stage]}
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
                      checking
                        ? "이 캐릭터로 파츠 복원"
                        : options.complete
                          ? "AI로 캐릭터 완성 · 유료 1회"
                          : "배경 제거 및 캐릭터 준비",
                      problem
                        ? "기준점을 확인하세요"
                        : changed
                          ? "수정한 위치로 다시 복원"
                          : "실시간 장면 만들기",
                      "실행 파일 ZIP 저장",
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
              {button("처음으로", clear, <Text style={s.tint}>처음으로</Text>, {
                alignSelf: "center",
                padding: 10,
              })}
            </View>
          ) : (
            <Text style={[s.meta, { textAlign: "center" }]}>
              {stage
                ? "1시간 동안 위치를 다시 조정할 수 있습니다."
                : checking
                  ? "완성 이미지를 사용하며 추가 생성 비용은 없습니다."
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
