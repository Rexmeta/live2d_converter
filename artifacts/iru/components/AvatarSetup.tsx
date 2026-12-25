import React from "react";
import { View, Text, StyleSheet, Switch, Pressable, Image } from "react-native";
import * as Picker from "expo-image-picker";
import colors from "@/constants/colors";
import { readArt } from "./studioFiles";
import type { PuppetInput } from "@workspace/api-client-react";
const c = colors.light;
export const bgColors = {
  studio: c.glow,
  sky: "#B3D8FF",
  mint: "#A0E4CF",
  green: "#00C749",
  transparent: c.night,
  custom: c.surface,
};
export type Options = Required<
  Pick<
    PuppetInput,
    | "scope"
    | "style"
    | "useThree"
    | "artStyle"
    | "restoration"
    | "complete"
    | "volume"
    | "backdrop"
    | "scenery"
  >
> & { preview: string; outfit: string };
export const defaults: Options = {
  scope: "upper",
  style: "illustration",
  complete: false,
  volume: false,
  restoration: "neutral",
  artStyle: "atelier",
  useThree: false,
  backdrop: "studio",
  scenery: "",
  preview: "",
  outfit: "",
};
export function AvatarSetup({
  options: o,
  update,
  disabled,

  report,
}: {
  options: Options;
  update: (v: Options) => void;
  disabled: boolean;

  report: (text: string) => void;
}) {
  const neutral = o.restoration === "neutral";
  const identity = o.restoration === "identity";
  function row(
    key: "artStyle" | "scope" | "style" | "backdrop" | "outfit" | "restoration",
    label: string,
    choices: string[][],
  ) {
    return (
      <View style={s.section}>
        <Text style={s.label}>{label}</Text>
        <View style={s.buttons}>
          {choices.map(([id, text]) => {
            const active = o[key] === id;
            return (
              <Pressable
                key={id}
                accessibilityRole="radio"
                accessibilityState={{ checked: active }}
                testID={`${key}-${id}`}
                disabled={disabled}
                onPress={async () => {
                  if (key === "backdrop" && id === "custom") {
                    try {
                      const photo = await Picker.launchImageLibraryAsync({
                        mediaTypes: ["images"],
                        quality: 0.87,
                      });
                      if (photo.canceled) return;
                      const asset = photo.assets[0];
                      if ((asset.fileSize ?? 0) > 4700000) throw Error();
                      const raw = await readArt(asset.uri, asset.file);
                      if (raw.length > 6500000) throw Error();
                      update({
                        ...o,
                        backdrop: "custom",
                        preview: asset.uri,
                        scenery: raw,
                      });
                      report("");
                    } catch {
                      report("4.5MB 이하의 배경 이미지를 선택하세요.");
                    }
                    return;
                  }
                  if (key === "restoration") {
                    const restoration = id as Options["restoration"];
                    update({
                      ...o,
                      restoration,
                      complete: false,
                      ...(restoration === "identity" ||
                      restoration === "neutral"
                        ? {
                            style: "illustration" as const,
                            volume: false,
                            outfit: "",
                          }
                        : restoration === "depth"
                          ? {
                              scope: "face" as const,
                              style: "portrait" as const,
                              volume: false,
                            }
                          : {}),
                    });
                  } else update({ ...o, [key]: id });
                  report("");
                }}
                style={[s.option, active && s.selected]}
              >
                {key === "backdrop" && id !== "custom" && (
                  <View
                    style={[
                      s.dot,
                      {
                        backgroundColor: bgColors[id as keyof typeof bgColors],
                      },
                    ]}
                  />
                )}
                <Text style={[s.text, active && s.on]}>{text}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    );
  }
  return (
    <View style={{ gap: 18 }}>
      <Text style={s.description}>
        {neutral
          ? "한 명의 일러스트에서 눈·얼굴·머리·옷의 형태를 분석해 정면으로 다시 그립니다. 두 눈과 입이 잘 보이는 그림을 선택하세요. 가려진 부분과 복잡한 장식은 달라질 수 있어요."
          : identity
            ? "Gemini가 먼저 눈과 눈썹이 가려지지 않은 정면 정자세 그림을 만들고, 배경을 지운 뒤 눈·눈썹·입·앞머리를 레이어로 나눠 Live2D 방식으로 움직입니다."
            : "색과 비율을 참고해 정면 자세로 새로 그립니다. 의상과 장식은 달라질 수 있어요."}
      </Text>
      {row("restoration", "복원 방식", [
        ["neutral", "정자세"],
        ["identity", "원본 유지"],
        ["classic", "다시 그리기"],
        ["fit", "정밀 복원 · 실험"],
        ["depth", "실사 3D · 실험"],
      ])}
      {identity && (
        <>
          {row("scope", "화면 범위", [
            ["face", "얼굴"],
            ["upper", "상반신"],
            ["full", "전신"],
          ])}
          <Text style={s.description}>
            이미지를 Gemini에 보내며 생성할 때마다 비용이 들어요. 설정에 저장한
            Gemini 키가 있으면 Google 계정에, 없으면 Replit 크레딧에 청구돼요(검사에
            걸리면 최대 2회 편집). 정자세로 바꾸면서 앞머리나 세부 모양이 원본과
            조금 달라질 수 있어요.
          </Text>
        </>
      )}
      {neutral && (
        <>
          <View style={s.card}>
            <View style={s.between}>
              <Text style={s.label}>Three.js 2.5D</Text>
              <Switch
                testID="useThree"
                value={o.useThree}
                disabled={disabled}
                onValueChange={(useThree) => update({ ...o, useThree })}
                trackColor={{ true: c.lavender }}
              />
            </View>
            <Text style={s.description}>
              {o.useThree
                ? "입체감과 조명을 카메라 탭에서 조절할 수 있어요. 실행 파일에 Three.js가 포함되며 WebGL 2를 사용할 수 없으면 2D로 재생합니다."
                : "기본은 경량 2D입니다. 회전할 때 얼굴과 머리카락의 깊이 차이를 표현하려면 켜세요."}
            </Text>
          </View>
          {row("artStyle", "화풍", [
            ["atelier", "일러스트"],
            ["anime", "일본 애니"],
            ["cel", "수채 애니"],
            ["romance", "순정만화"],
            ["caricature", "캐리커처"],
            ["cat", "고양이"],
          ])}
          <Text style={s.description}>
            생성 후에도 동작 탭에서 화풍을 바로 바꿀 수 있어요. 추가 이미지 편집
            비용은 없습니다.
          </Text>
          {row("scope", "구현 범위", [
            ["face", "얼굴"],
            ["upper", "상반신"],
            ["full", "전신"],
          ])}
          <View style={s.card}>
            <View style={s.between}>
              <Text style={s.label}>AI로 정면 보완</Text>
              <Switch
                testID="complete"
                value={o.complete}
                disabled={disabled}
                onValueChange={(complete) => update({ ...o, complete })}
                trackColor={{ true: c.lavender }}
              />
            </View>
            <Text style={s.description}>
              {o.complete
                ? "인물 이미지를 OpenAI 또는 Gemini에 보내 정면으로 편집합니다. 유료 1회이며 캐릭터 외형이 달라질 수 있어요."
                : "서버의 로컬 모델로 분석합니다. 심한 측면이나 가림 때문에 생성이 어려울 때만 보완을 켜세요."}
            </Text>
          </View>
        </>
      )}
      {!neutral && !identity && o.restoration !== "classic" && (
        <Text style={s.description}>
          {o.restoration === "depth"
            ? "정면 사진 한 장 · 얼굴 전용 인물화입니다. 코·턱·눈꺼풀 깊이와 가려진 부위는 추정하며 실제 모습과 다를 수 있어요. 생성 후 동작에서 ±45°와 대화 시연을 확인하세요."
            : "사진과 일러스트의 좌우 윤곽을 따로 맞춥니다. 얼굴이 작거나 가려지면 오차가 커질 수 있어요."}{" "}
          생성 기록에서 원본·기존·실험 결과를 비교하세요. AI 디자인 보완은
          사용하지 않습니다.
        </Text>
      )}
      {!neutral && !identity && o.restoration !== "depth" && (
        <>
          {row("scope", "구현 범위", [
            ["face", "얼굴"],
            ["upper", "상반신"],
            ["full", "전신"],
          ])}
          {o.scope === "full" && (
            <View style={s.card}>
              {row("outfit", "하의와 신발", [
                ["", "자동"],
                ["청바지", "청바지 · 운동화"],
                ["정장 바지", "정장 바지 · 구두"],
                ["플리츠 스커트", "스커트 · 구두"],
              ])}
              <Text style={s.description}>
                원본에 보이지 않는 다리와 신발은 추정해요. 자동 대신 의상을
                고르면 선택한 조합으로 그립니다.
              </Text>
            </View>
          )}
          {row("style", "캐릭터 스타일", [
            ["portrait", "인물화"],
            ["cartoon", "카툰"],
            ["illustration", "일러스트"],
          ])}
          {o.restoration === "classic" && (
            <View style={s.card}>
              <View style={s.between}>
                <Text style={s.label}>AI 디자인 보완</Text>
                <Switch
                  testID="complete"
                  value={o.complete}
                  disabled={disabled}
                  onValueChange={(complete) => update({ ...o, complete })}
                  trackColor={{ true: c.lavender }}
                />
              </View>
              <Text style={s.description}>
                {o.complete
                  ? "인물과 설명을 OpenAI 또는 Gemini에 보내 기본 포즈를 먼저 디자인합니다. 편집 1회에 크레딧이 차감되며 결과는 코드로 다시 그립니다."
                  : "끄면 사진의 색과 비율을 바탕으로 코드가 직접 그립니다. 세부 의상과 장식은 단순화됩니다."}
              </Text>
            </View>
          )}
          <View style={s.section}>
            <Text style={s.label}>라이브 아바타 형식</Text>
            <View style={s.buttons}>
              {["2D 라이브", "3D 입체 메시"].map((text, i) => (
                <Pressable
                  testID={`volume-${i}`}
                  key={text}
                  disabled={disabled}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: o.volume === !!i }}
                  onPress={() => update({ ...o, volume: !!i })}
                  style={[s.option, o.volume === !!i && s.selected]}
                >
                  <Text style={[s.text, o.volume === !!i && s.on]}>{text}</Text>
                </Pressable>
              ))}
            </View>
            {o.volume && (
              <Text style={s.description}>
                앞면에서 두께와 뒷면 색을 추정해 회전 가능한 메시를 만듭니다.
                실제 뒷모습과 다를 수 있어요.
              </Text>
            )}
          </View>
        </>
      )}
      {row("backdrop", "장면 배경", [
        ["studio", "스튜디오"],
        ["sky", "하늘"],
        ["mint", "민트"],
        ["green", "그린"],
        ["transparent", "투명"],
        ["custom", "내 사진"],
      ])}
      {o.backdrop === "custom" && (
        <Image
          source={{ uri: o.preview }}
          style={{ height: 86, borderRadius: 14 }}
        />
      )}
    </View>
  );
}
const s = StyleSheet.create({
  section: { gap: 9 },
  label: { color: c.ink, fontSize: 15, fontWeight: "600" },
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  option: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    borderColor: c.line,
    borderWidth: 1,
    paddingHorizontal: 10,
    minHeight: 42,
    borderRadius: 12,
    backgroundColor: c.surface,
    gap: 5,
  },
  selected: { borderColor: c.lavender, backgroundColor: c.base },
  text: { color: c.soft, fontSize: 13, fontWeight: "600" },
  on: { color: c.lavender },
  description: { color: c.soft, fontSize: 13, lineHeight: 20 },
  card: { backgroundColor: c.surface, borderRadius: 14, padding: 13, gap: 6 },
  between: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  dot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    borderColor: c.soft,
    borderWidth: 1,
  },
});
