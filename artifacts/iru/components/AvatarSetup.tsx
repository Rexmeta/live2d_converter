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
    "scope" | "style" | "complete" | "volume" | "backdrop" | "scenery"
  >
> & { preview: string };
export const defaults: Options = {
  scope: "original",
  style: "original",
  complete: false,
  volume: false,
  backdrop: "studio",
  scenery: "",
  preview: "",
};
export function AvatarSetup({
  options: o,
  update,
  disabled,
  sceneOnly = false,
  report,
}: {
  options: Options;
  update: (v: Options) => void;
  disabled: boolean;
  sceneOnly?: boolean;
  report: (text: string) => void;
}) {
  function row(
    key: "scope" | "style" | "backdrop",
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
                  update({ ...o, [key]: id });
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
      {!sceneOnly && (
        <>
          {row("scope", "구현 범위", [
            ["original", "원본 범위"],
            ["face", "얼굴"],
            ["upper", "상반신"],
            ["full", "전신"],
          ])}
          {row("style", "캐릭터 스타일", [
            ["original", "원본 유지"],
            ["cartoon", "카툰"],
            ["illustration", "일러스트"],
          ])}
          <View style={s.card}>
            <View style={s.between}>
              <Text style={s.label}>AI로 부족한 부분 그리기</Text>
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
                ? "분리한 인물과 설명을 OpenAI에 보내 한 장을 생성합니다. 프로젝트 크레딧이 차감되며 원본과 차이가 날 수 있어요."
                : "원본 안에서 배경 제거와 화풍 변환을 합니다. 사진에 없는 신체나 잘린 머리를 그리려면 켜세요."}
            </Text>
          </View>
        </>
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
            앞면에서 두께와 뒷면 색을 추정해 회전 가능한 메시를 만듭니다. 실제
            뒷모습과 다를 수 있어요.
          </Text>
        )}
      </View>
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
