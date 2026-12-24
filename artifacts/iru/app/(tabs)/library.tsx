import { MotionPlayer } from "@/components/MotionPlayer";
import { RemixDraft } from "@/components/remixDraft";
import React, { useState, useCallback } from "react";
import {
  View,
  Text,
  Image,
  TextInput,
  StyleSheet,
  Pressable,
  Platform,
  ActivityIndicator,
} from "react-native";
import { useAuth } from "@clerk/expo";
import { useRouter, useFocusEffect, useLocalSearchParams } from "expo-router";
import { Feather } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  usePartLibrary,
  usePartThumbs,
  useMixParts,
  type Mix,
  type PartLibrary200,
  type PuppetResult,
} from "@workspace/api-client-react";
import { KeyboardAwareScrollViewCompat as Scroll } from "@/components/KeyboardAwareScrollViewCompat";
import { saveCard } from "@/components/studioFiles";
import { Puppet } from "@/components/Puppet";
import {
  categories,
  detailedGroups,
  legacyGroups,
  required,
  tints,
  palettes,
  recommend,
  distance,
} from "@/components/mixPlanner";
import colors from "@/constants/colors";
const c = colors.light;
function Action({
  label,
  go,
  main = false,
  selected = false,
  icon,
}: {
  label: string;
  go: () => void;
  main?: boolean;
  selected?: boolean;
  icon?: React.ComponentProps<typeof Feather>["name"];
}) {
  const color = main ? c.night : selected ? c.lavender : c.ink;
  return (
    <Pressable
      accessibilityRole="button"
      testID={label}
      onPress={go}
      style={({ pressed }) => [
        s.button,
        selected && s.active,
        main && s.main,
        pressed && { opacity: 0.6 },
      ]}
    >
      {icon && <Feather name={icon} color={color} size={17} />}
      <Text style={{ color, fontSize: 14, fontWeight: "700" }}>{label}</Text>
    </Pressable>
  );
}
export default function Library() {
  const { userId } = useAuth();
  const router = useRouter();
  const inset = useSafeAreaInsets();
  const { source, visit } = useLocalSearchParams<{
    source?: string;
    visit?: string;
  }>();
  const { data, isError, refetch, isFetching } = usePartLibrary({
    query: { queryKey: ["part-library", userId], enabled: !!userId, retry: 1 },
  });
  useFocusEffect(
    useCallback(() => {
      if (userId) void refetch();
    }, [userId, refetch]),
  );
  const ready = !!userId && data && data.packs.length > 0;
  const [choice, choose] = useState<number>();
  const generation = (p: { slots: number[]; tags: string }) =>
    p.tags.startsWith("코드 복원")
      ? 3
      : p.slots.length === 4
        ? 0
        : p.tags.startsWith("독립 작화")
          ? 2
          : 1;
  const modes = [3, 2, 1, 0].filter((k) =>
    data?.packs.some((p) => generation(p) === k),
  );
  const targeted = data?.packs.find((p) => p.id === source);
  const mode =
    choice !== undefined && modes.includes(choice)
      ? choice
      : targeted
        ? generation(targeted)
        : modes[0];
  const sets = data?.packs.filter((p) => generation(p) === mode) ?? [];
  const initial = sets.find((p) => p.id === source)?.id;
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: c.night,
        paddingTop: Platform.OS === "web" ? 67 : inset.top + 10,
      }}
    >
      <View style={[s.wrap, s.header]}>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={s.title}>파츠 라이브러리</Text>
          <Text style={s.meta}>
            {ready
              ? `${data.packs.reduce((n, p) => n + p.slots.length, 0)}개 파츠   ·   ${data.recipes.length}개 레시피`
              : "내 캐릭터로 만드는 새로운 조합"}
          </Text>
        </View>
        <Action
          label="이미지 추가"
          icon="plus"
          go={() => router.navigate("/")}
        />
      </View>
      {ready && modes.length > 1 && (
        <View style={[s.wrap, s.row, { marginBottom: 12, flexWrap: "wrap" }]}>
          {modes.map((k) => (
            <Action
              key={k}
              label={["기존 세트", "이전 분리", "독립 작화", "코드 복원"][k]}
              selected={mode === k}
              go={() => choose(k)}
            />
          ))}
        </View>
      )}
      {ready ? (
        <Wizard
          key={`${userId}-${visit}-${initial}-${mode}`}
          data={{
            packs: sets,
            recipes: data.recipes.filter((r) =>
              r.sources.every((id) => !id || sets.some((p) => p.id === id)),
            ),
          }}
          anchor={!!initial}
          first={initial || sets[0].id}
          reload={() => void refetch()}
        />
      ) : (
        <Scroll
          contentContainerStyle={[s.wrap, { gap: 20, paddingBottom: 48 }]}
        >
          <View style={s.card}>
            <Feather name="layers" size={34} color={c.accent2} />
            <Text style={s.title}>조합 마법사</Text>
            <Text style={s.copy}>
              캐릭터 하나로 의상 색을 바꾸고, 두 번째부터는 서로 다른 눈과 입,
              의상을 조합해 보세요.
            </Text>
            {[
              "이미지로 모델을 만들면 파츠가 쌓여요",
              "원하는 분위기를 입력하거나 직접 골라요",
              "미리 보고 새 모델과 레시피를 저장해요",
            ].map((v, i) => (
              <View key={v} style={s.row}>
                <Text style={s.accent}>0{i + 1}</Text>
                <Text style={s.copy}>{v}</Text>
              </View>
            ))}
            {!userId ? (
              <Action
                main
                label="로그인하고 시작"
                go={() => router.push("/settings")}
              />
            ) : isFetching ? (
              <ActivityIndicator color={c.lavender} />
            ) : isError ? (
              <Action
                label="불러오기 실패 · 다시 시도"
                go={() => void refetch()}
              />
            ) : (
              <Action
                main
                label="첫 캐릭터 만들기"
                go={() => router.navigate("/")}
              />
            )}
          </View>
          <Text style={s.meta}>
            저장된 파츠끼리 조합하면 Gemini 호출 없이 새 모델을 만들 수 있어요.
            업데이트 이후 생성한 모델부터 보관됩니다.
          </Text>
        </Scroll>
      )}
    </View>
  );
}
function Wizard({
  data,
  first,
  anchor,
  reload,
}: {
  data: PartLibrary200;
  first: string;
  anchor: boolean;
  reload: () => void;
}) {
  const { setDraft } = React.useContext(RemixDraft);
  const router = useRouter();
  const { packs, recipes } = data;
  const selected = packs.find((p) => p.id === first) ?? packs[0];
  const detailed = selected.slots.length > 4;
  const groups = detailed ? detailedGroups : legacyGroups;
  const [category, setCategory] = useState(0);
  const positions = detailed ? categories[category].slots : [0, 1, 2, 3];
  const [mix, setMix] = useState<Mix>({
    sources: groups.map((_, i) => (selected.slots.includes(i) ? first : "")),
    name: "새 캐릭터",
    description: "",
    color: "original",
  });
  const [step, go] = useState(0),
    [locked, lock] = useState(groups.map((_, i) => i === 0 && anchor)),
    [slot, select] = useState(0),
    [filter, search] = useState(""),
    [page, paginate] = useState(0),
    [round, shuffle] = useState(0),
    [prompt, write] = useState(""),
    [reason, explain] = useState(""),
    [error, notify] = useState(""),
    [result, show] = useState<PuppetResult>(),
    [recipeLimit, more] = useState(5);
  const request = useMixParts();
  const face = packs.find((p) => p.id === mix.sources[0]) || packs[0];
  const pool = packs
    .filter((p) => p.slots.includes(slot))
    .filter((p) =>
      `${p.name} ${p.tags}`.toLowerCase().includes(filter.trim().toLowerCase()),
    )
    .sort((a, b) => (slot ? distance(face, a) - distance(face, b) : 0));
  const visible = pool.slice(page * 9, page * 9 + 9);
  const ids = [
    ...new Set([...mix.sources.filter(Boolean), ...visible.map((p) => p.id)]),
  ].join(",");
  const thumbs = usePartThumbs({ ids }, { query: { staleTime: 300000 } });
  function image(id: string, index: number) {
    if (!id)
      return (
        <View
          style={[s.image, { alignItems: "center", justifyContent: "center" }]}
        >
          <Feather name="minus" size={16} color={c.soft} />
          <Text style={s.meta}>없음</Text>
        </View>
      );
    const png = thumbs.data?.find((t) => t.id === id)?.thumbs[index];
    return png ? (
      <Image
        resizeMode="contain"
        style={s.image}
        source={{ uri: "data:image/png;base64," + png }}
      />
    ) : (
      <View style={s.image} />
    );
  }
  function edit(next: Mix) {
    setMix(next);
    show(undefined);
    notify("");
  }
  function suggest() {
    if (locked.every(Boolean)) {
      notify("고정한 파츠를 하나 이상 풀어 주세요.");
      return;
    }
    const suggestion = recommend(packs, mix, locked, prompt, round);
    edit(suggestion.mix);
    explain(suggestion.reason);
    shuffle(round + 1);
    go(1);
  }
  const [interactive, setInteractive] = useState(true);
  async function submit(build: boolean) {
    notify("");
    try {
      const res = await request.mutateAsync({
        data: { ...mix, build, interactive: interactive && detailed },
      });
      show(res);
      go(build ? 3 : 2);
      if (build) reload();
    } catch (e) {
      notify(
        (e as { data?: { message: string } }).data?.message ||
          "조합을 처리하지 못했어요. 잠시 후 다시 시도하세요.",
      );
    }
  }
  async function download(model: boolean, sources = false) {
    if (!result) return;
    try {
      await saveCard(
        sources ? result.sourcesZip! : model ? result.model : result.zip,
        `${mix.name}-${sources ? "Layers" : result.interactive ? "Iru-Motion" : model ? "Live2D" : "AIRI"}`,
      );
      notify("저장 요청을 보냈어요.");
    } catch {
      notify("저장 공간과 공유 권한을 확인하세요.");
    }
  }
  return (
    <Scroll
      key={step}
      bottomOffset={20}
      contentContainerStyle={[s.wrap, { gap: 16, paddingBottom: 60 }]}
    >
      <View style={s.row}>
        {["조건", "파츠 선택", "미리보기", "모델 저장"].map((label, i) => (
          <Text key={label} style={[s.meta, i === step && s.accent]}>
            {i + 1} {label}
          </Text>
        ))}
      </View>
      {request.isPending ? (
        <View style={s.card}>
          <ActivityIndicator color={c.lavender} />
          <Text style={s.copy}>
            {step === 2
              ? "레이어 조립 · 모션 검사 · ZIP 생성 중"
              : "얼굴 기준점에 파츠를 맞추고 있어요"}
          </Text>
        </View>
      ) : (
        <>
          {step === 0 && (
            <>
              <View style={s.card}>
                <Text style={s.title}>조합 마법사</Text>
                <Text style={s.copy}>어떤 캐릭터를 만들까요?</Text>
                <TextInput
                  testID="추천 조건"
                  style={s.field}
                  placeholder="예: 차분한 분위기, 큰 눈, 민트"
                  placeholderTextColor={c.soft}
                  value={prompt}
                  maxLength={120}
                  onChangeText={(v) => {
                    write(v);
                    shuffle(0);
                  }}
                />
                <View style={s.row}>
                  {[
                    "밝은",
                    "차분한",
                    "따뜻한",
                    "시원한",
                    "큰 눈",
                    "작은 눈",
                    "민트",
                    "핑크",
                  ].map((t) => (
                    <Action
                      key={t}
                      label={t}
                      selected={prompt.includes(t)}
                      go={() => {
                        write(
                          prompt.includes(t)
                            ? prompt.replace(t, "").trim()
                            : `${prompt} ${t}`.trim(),
                        );
                        shuffle(0);
                      }}
                    />
                  ))}
                </View>
                <Text style={s.meta}>
                  캐릭터 이름, 의상 밝기·색감, 눈 크기를 기준으로 내 파츠에서
                  찾아요. 원하는 파츠는 다음 단계에서 고정하세요.
                </Text>
                <Action main icon="zap" label="추천 조합 만들기" go={suggest} />
                <Action label="직접 파츠 고르기" go={() => go(1)} />
              </View>
              <Text style={s.heading}>
                {detailed
                  ? `현재 조합 · ${mix.sources.filter(Boolean).length}개 레이어`
                  : "기존 세트 · 4그룹"}
              </Text>
              <Text style={s.meta}>
                {detailed
                  ? "머리카락과 장식, 몸통과 겉옷을 따로 고를 수 있어요."
                  : "이전 세트는 4그룹으로 유지됩니다. 새 이미지로 만들면 독립 파츠로 저장돼요."}
              </Text>
              {detailed && (
                <View style={s.row}>
                  {categories.map((cat, k) => (
                    <Action
                      key={k}
                      label={cat.name}
                      selected={category === k}
                      go={() => {
                        setCategory(k);
                        select(cat.slots[0]);
                        search("");
                        paginate(0);
                      }}
                    />
                  ))}
                </View>
              )}
              <View style={[s.grid, { flexWrap: "wrap" }]}>
                {positions.map((i) => (
                  <Pressable
                    testID={`시작 ${groups[i]}`}
                    key={i}
                    style={[s.tile, detailed && s.detail]}
                    onPress={() => {
                      select(i);
                      go(1);
                    }}
                  >
                    {image(mix.sources[i], i)}
                    <Text style={s.copy}>{groups[i]}</Text>
                  </Pressable>
                ))}
              </View>
              <Text style={s.heading}>저장한 레시피</Text>
              {!recipes.length && (
                <Text style={s.meta}>
                  모델을 완성하면 여기에 조합이 저장돼요.
                </Text>
              )}
              {recipes.slice(0, recipeLimit).map((r, i) => (
                <Pressable
                  testID={`레시피 ${i}`}
                  key={i}
                  style={s.card}
                  onPress={() => {
                    edit(r);
                    lock(groups.map(() => false));
                    explain("저장한 레시피를 불러왔어요.");
                    go(1);
                  }}
                >
                  <Text style={s.heading}>{r.name} ›</Text>
                  <Text style={s.meta}>
                    {[...new Set(r.sources.filter(Boolean))]
                      .map((id) => packs.find((p) => p.id === id)?.name)
                      .join(" · ")}{" "}
                    / {tints[r.color]}
                  </Text>
                </Pressable>
              ))}
              {recipes.length > recipeLimit && (
                <Action
                  label="레시피 더 보기"
                  go={() => more(recipeLimit + 10)}
                />
              )}
            </>
          )}
          {step === 1 && (
            <>
              <View style={s.row}>
                <Action icon="chevron-left" label="조건" go={() => go(0)} />
                <Action icon="shuffle" label="다시 추천" go={suggest} />
              </View>
              {!!reason && <Text style={s.meta}>{reason}</Text>}
              {packs.length === 1 && (
                <Text style={s.accent}>
                  첫 세트예요. 의상 색을 바꾸거나 다른 이미지를 추가해 보세요.
                </Text>
              )}
              {detailed && (
                <View style={s.row}>
                  {categories.map((cat, k) => (
                    <Action
                      key={k}
                      label={cat.name}
                      selected={category === k}
                      go={() => {
                        setCategory(k);
                        select(cat.slots[0]);
                        search("");
                        paginate(0);
                      }}
                    />
                  ))}
                </View>
              )}
              <View style={[s.grid, { flexWrap: "wrap" }]}>
                {positions.map((i) => (
                  <Pressable
                    key={i}
                    testID={`선택 ${groups[i]}`}
                    style={[
                      s.tile,
                      detailed && s.detail,
                      slot === i && s.active,
                    ]}
                    onPress={() => {
                      select(i);
                      search("");
                      paginate(0);
                    }}
                  >
                    {image(mix.sources[i], i)}
                    <Text style={s.copy}>{groups[i]}</Text>
                    <Text numberOfLines={1} style={s.meta}>
                      {packs.find((p) => p.id === mix.sources[i])?.name}
                    </Text>
                    <Feather
                      name={locked[i] ? "lock" : "unlock"}
                      color={locked[i] ? c.accent2 : c.soft}
                      size={13}
                    />
                  </Pressable>
                ))}
              </View>
              <View style={s.row}>
                <Text style={s.heading}>
                  {groups[slot]} · {pool.length}개
                </Text>
                <Action
                  icon={locked[slot] ? "lock" : "unlock"}
                  label={locked[slot] ? "고정 해제" : "추천 시 고정"}
                  selected={locked[slot]}
                  go={() => lock(locked.map((v, i) => (slot === i ? !v : v)))}
                />
              </View>
              {detailed && (
                <View style={s.row}>
                  {!required.includes(slot) && !!mix.sources[slot] && (
                    <Action
                      label={`${groups[slot]} 빼기`}
                      icon="minus-circle"
                      go={() => {
                        edit({
                          ...mix,
                          sources: mix.sources.map((id, i) =>
                            i === slot ? "" : id,
                          ),
                        });
                        explain(
                          "이 파츠를 뺐어요. 추천할 때도 비워 두려면 고정하세요.",
                        );
                      }}
                    />
                  )}
                  {category !== 4 && (
                    <Action
                      label="선택 세트로 맞추기"
                      go={() => {
                        const p =
                          packs.find((p) => p.id === mix.sources[slot]) || face;
                        edit({
                          ...mix,
                          sources: mix.sources.map((id, i) =>
                            positions.includes(i) &&
                            !locked[i] &&
                            i !== 4 &&
                            i !== 3
                              ? p.slots.includes(i)
                                ? p.id
                                : ""
                              : id,
                          ),
                        });
                        explain("고정한 파츠와 몸통·겉옷은 유지했어요.");
                      }}
                    />
                  )}
                </View>
              )}
              <TextInput
                style={s.field}
                testID="파츠 검색"
                placeholder="캐릭터 이름 또는 태그 검색"
                placeholderTextColor={c.soft}
                value={filter}
                onChangeText={(v) => {
                  search(v);
                  paginate(0);
                }}
              />
              {thumbs.isError && (
                <Action
                  label="이미지 다시 불러오기"
                  go={() => void thumbs.refetch()}
                />
              )}
              <View style={[s.grid, { flexWrap: "wrap" }]}>
                {visible.map((p) => (
                  <Pressable
                    testID={`파츠 ${p.id}`}
                    key={p.id}
                    style={[
                      s.tile,
                      { width: "31%", flexGrow: 0, flexBasis: "31%" },
                      p.id === mix.sources[slot] && s.active,
                    ]}
                    onPress={() => {
                      edit({
                        ...mix,
                        sources: mix.sources.map((v, i) =>
                          slot === i ? p.id : v,
                        ),
                      });
                      explain("직접 선택한 파츠는 추천 시 고정할 수 있어요.");
                    }}
                  >
                    {image(p.id, slot)}
                    <Text numberOfLines={1} style={s.copy}>
                      {p.name}
                    </Text>
                    <Text style={s.meta}>{p.tags}</Text>
                    {slot !== 0 && (
                      <Text style={s.accent}>
                        {distance(face, p) < 0.45 ? "비율 유사" : "정렬 확인"}
                      </Text>
                    )}
                  </Pressable>
                ))}
              </View>
              {!pool.length && (
                <Text style={s.meta}>
                  검색 결과가 없어요. 다른 이름이나 태그를 입력하세요.
                </Text>
              )}
              {pool.length > 9 && (
                <View style={s.row}>
                  {page > 0 && (
                    <Action label="이전" go={() => paginate(page - 1)} />
                  )}
                  <Text style={s.meta}>
                    {page + 1} / {Math.ceil(pool.length / 9)}
                  </Text>
                  {(page + 1) * 9 < pool.length && (
                    <Action label="다음" go={() => paginate(page + 1)} />
                  )}
                </View>
              )}
              <Text style={s.heading}>의상 색상</Text>
              <View style={s.row}>
                {palettes.map((k) => (
                  <Action
                    key={k}
                    label={tints[k]}
                    selected={mix.color === k}
                    go={() => edit({ ...mix, color: k })}
                  />
                ))}
              </View>
              <Action main label="조합 미리보기" go={() => submit(false)} />
            </>
          )}
          {step === 2 && result && (
            <>
              <View style={s.card}>
                <Image
                  resizeMode="contain"
                  style={{ width: "100%", height: 270 }}
                  source={{ uri: "data:image/png;base64," + result.preview }}
                />
                <Text style={s.meta}>
                  입을 벌린 상태예요. 안경과 눈, 목과 옷 경계가 어색하면 같은
                  세트의 파츠로 맞춰 보세요.
                </Text>
              </View>
              <Text style={s.heading}>캐릭터 이름과 소개</Text>
              <TextInput
                style={s.field}
                testID="조합 이름"
                maxLength={80}
                value={mix.name}
                onChangeText={(name) => setMix({ ...mix, name })}
              />
              <TextInput
                style={s.field}
                testID="조합 소개"
                multiline
                maxLength={4000}
                placeholder="성격이나 세계관 (선택)"
                placeholderTextColor={c.soft}
                value={mix.description}
                onChangeText={(description) => setMix({ ...mix, description })}
              />
              {detailed && (
                <View style={s.row}>
                  <Action
                    selected={interactive}
                    label="코드 모션"
                    go={() => setInteractive(true)}
                  />
                  <Action
                    label="Live2D 호환"
                    selected={!interactive}
                    go={() => setInteractive(false)}
                  />
                </View>
              )}
              <Action
                main
                label="모델 생성 · 레시피 저장"
                go={() =>
                  mix.name.trim()
                    ? submit(true)
                    : notify("캐릭터 이름을 입력하세요.")
                }
              />
              <Action
                icon="image"
                label="이 조합을 참고 그림으로 보내기"
                go={() => {
                  if (result.preview && result.width && result.height) {
                    setDraft({
                      uri: "data:image/png;base64," + result.preview,
                      width: result.width,
                      height: result.height,
                      name: mix.name.trim() || "새 캐릭터",
                      description: mix.description,
                    });
                    router.navigate("/");
                  } else notify("미리보기를 다시 만들어 주세요.");
                }}
              />
              <Text style={s.meta}>
                경계나 그림체를 통일하고 싶다면 만들기에서 새로 그려 보세요.
                Gemini 비용이 발생하며, 완성한 파츠가 다시 쌓여요.
              </Text>
              <Action
                label="파츠 다시 선택"
                go={() => {
                  notify("");
                  go(1);
                }}
              />
            </>
          )}
          {step === 3 && result && (
            <>
              <Text style={s.title}>{mix.name}</Text>
              <View style={{ height: result.interactive ? 680 : 350 }}>
                {result.interactive ? (
                  <MotionPlayer html={result.model} />
                ) : (
                  <Puppet model={result.model} />
                )}
              </View>
              <Text style={s.accent}>
                {result.message ||
                  (result.interactive
                    ? "레시피 저장 완료 · ZIP을 풀고 index.html을 여세요."
                    : "모션 검사 통과 · 레시피 저장 완료")}
              </Text>
              <Action
                main
                icon="download"
                label={
                  result.interactive ? "코드 모션 ZIP 저장" : "AIRI ZIP 저장"
                }
                go={() => download(false)}
              />
              {result.sourcesZip && (
                <Action
                  label="파츠 원본 저장 · PSD + 투명 PNG"
                  go={() => download(false, true)}
                />
              )}
              {!result.interactive && (
                <Action label="Live2D ZIP 저장" go={() => download(true)} />
              )}
              <Action
                icon="layers"
                label="이 조합에서 새로 만들기"
                go={() => {
                  edit({ ...mix, name: mix.name.slice(0, 74) + " 변형" });
                  go(1);
                }}
              />
              <Action label="조합 마법사로" go={() => go(0)} />
            </>
          )}
          {!!error && <Text style={{ color: c.alert }}>{error}</Text>}
        </>
      )}
    </Scroll>
  );
}
const s = StyleSheet.create({
  wrap: {
    alignSelf: "center",
    width: "100%",
    maxWidth: 510,
    paddingHorizontal: 18,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingBottom: 20,
  },
  title: { color: c.ink, fontSize: 23, fontWeight: "800" },
  heading: { color: c.ink, fontSize: 17, fontWeight: "700" },
  meta: { fontSize: 12, color: c.soft, lineHeight: 18 },
  accent: { fontSize: 13, color: c.accent2, fontWeight: "700" },
  copy: { color: c.ink, lineHeight: 21, fontSize: 14, flexShrink: 1 },
  row: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 9 },
  grid: { flexDirection: "row", gap: 7 },
  detail: { flexBasis: "30%", flexGrow: 0, width: "30%" },
  tile: {
    flex: 1,
    minWidth: 0,
    gap: 5,
    alignItems: "center",
    backgroundColor: c.surface,
    borderRadius: 15,
    padding: 6,
    borderWidth: 1,
    borderColor: c.line,
  },
  image: { height: 60, width: "100%" },
  card: {
    gap: 15,
    backgroundColor: c.surface,
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: c.line,
  },
  field: {
    borderRadius: 13,
    backgroundColor: c.night,
    color: c.ink,
    borderColor: c.line,
    borderWidth: 1,
    padding: 14,
    fontSize: 15,
  },
  button: {
    borderRadius: 13,
    borderWidth: 1,
    borderColor: c.line,
    backgroundColor: c.surface,
    paddingHorizontal: 13,
    minHeight: 43,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  active: { borderColor: c.lavender, backgroundColor: c.base },
  main: { minHeight: 52, backgroundColor: c.lavender, borderColor: c.lavender },
});
