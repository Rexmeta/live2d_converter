import React from "react";
import {
  Image,
  Pressable,
  Text,
  View,
  StyleSheet,
  type ImageSourcePropType,
} from "react-native";
import type { PuppetResult } from "@workspace/api-client-react";
import colors from "@/constants/colors";
import { detailedGroups } from "./mixPlanner";
const c = colors.light;
export const firstLook = [0, 1, 13, 14, 15, 5];
export function RestorePanel({
  session,
  source,
  selection,
  select,
  paint,
}: {
  session: PuppetResult;
  source: ImageSourcePropType;
  selection: number[];
  select: (slots: number[]) => void;
  paint: (redrawOnly: boolean) => void;
}) {
  const [redraw, setRedraw] = React.useState(false);
  const all = session.availableSlots ?? [],
    missing = session.missingSlots ?? [],
    thumbs = session.partThumbs ?? [];
  const chip = (title: string, slots: number[]) => (
    <Pressable
      accessibilityRole="button"
      onPress={() => select(slots)}
      style={s.chip}
    >
      <Text style={s.action}>{title}</Text>
    </Pressable>
  );
  return (
    <View style={s.panel}>
      <Text style={s.title}>
        원본 복원 · {all.length - missing.length}/{all.length}개 완성
      </Text>
      <Text style={s.desc}>{session.identity}</Text>
      <View style={s.row}>
        {[
          source,
          thumbs.some(Boolean)
            ? { uri: "data:image/png;base64," + session.preview }
            : session.history?.find(
                  (e) => e.text.includes("원본 보존 영역") && e.image,
                )?.image
              ? {
                  uri:
                    "data:image/jpeg;base64," +
                    session.history?.find((e) =>
                      e.text.includes("원본 보존 영역"),
                    )?.image,
                }
              : source,
        ].map((img, i) => (
          <View key={i} style={{ flex: 1, gap: 5 }}>
            <Image source={img} resizeMode="contain" style={s.photo} />
            <Text style={s.label}>
              {!i ? "원본" : thumbs.some(Boolean) ? "파츠 합성본" : "영역 분할"}
            </Text>
          </View>
        ))}
      </View>
      <Text selectable style={s.desc}>
        {session.message}
      </Text>
      <Text style={s.title}>보완할 파츠 선택</Text>
      <Text style={s.desc}>
        원본에서 보이는 부분은 살리고, 가려지거나 잘린 부분을 채웁니다. 완성한
        파츠를 선택하면 해당 파츠만 다시 그립니다.
      </Text>
      <View style={s.row}>
        {chip(
          "눈과 앞머리",
          firstLook.filter((i) => all.includes(i)),
        )}
        {chip("미완성 전체", missing)}
        {chip("선택 해제", [])}
      </View>
      <View style={s.row}>
        {all.map((i) => {
          const on = selection.includes(i);
          return (
            <Pressable
              key={i}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              accessibilityLabel={detailedGroups[i]}
              onPress={() =>
                select(
                  on ? selection.filter((v) => v !== i) : [...selection, i],
                )
              }
              style={[s.tile, on && s.on]}
            >
              {thumbs[i] ? (
                <Image
                  source={{ uri: "data:image/jpeg;base64," + thumbs[i] }}
                  resizeMode="contain"
                  style={{ width: "100%", height: 52 }}
                />
              ) : null}
              <Text style={[s.label, on && s.action]}>
                {on ? "✓ " : ""}
                {detailedGroups[i]}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: redraw }}
        onPress={() => setRedraw(!redraw)}
        style={s.chip}
      >
        <Text style={s.action}>
          {redraw ? "☑" : "☐"} 분할 영역 대신 원본만 참고해 새로 그리기
        </Text>
      </Pressable>
      <Text style={s.desc}>
        {redraw
          ? "선택한 파츠의 원본 픽셀을 고정하지 않습니다. 다른 부위가 섞였을 때 사용하세요."
          : "원본 분할 영역을 고정하고 빈 부분을 복원합니다. 영역을 찾지 못한 부위는 원본을 참고해 따로 그립니다."}
      </Text>
      <Text style={s.desc}>
        이미지 요청 최대 {selection.length}회 · 모든 파츠가 모이면 원본 대조
        분석 1회가 추가됩니다. 실패한 요청도 과금될 수 있습니다.
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={() => paint(redraw)}
        disabled={!selection.length}
        style={[s.paint, !selection.length && { opacity: 0.45 }]}
      >
        <Text style={s.action}>
          {selection.length
            ? `선택한 ${selection.length}개 복원 · 유료`
            : "파츠를 선택하세요"}
        </Text>
      </Pressable>
    </View>
  );
}
const s = StyleSheet.create({
  panel: { gap: 12 },
  title: { fontSize: 17, color: c.ink, fontWeight: "700" },
  row: { flexDirection: "row", gap: 7, flexWrap: "wrap" },
  photo: {
    width: "100%",
    height: 178,
    borderRadius: 12,
    backgroundColor: c.surface,
  },
  label: { color: c.ink, fontSize: 12, textAlign: "center" },
  desc: { color: c.soft, lineHeight: 21, fontSize: 14 },
  tile: {
    width: "31%",
    gap: 6,
    justifyContent: "center",
    minHeight: 46,
    padding: 6,
    backgroundColor: c.surface,
    borderColor: c.surface,
    borderRadius: 10,
    borderWidth: 1,
  },
  on: { borderColor: c.lavender },
  chip: { padding: 9, borderRadius: 10, backgroundColor: c.surface },
  action: {
    fontWeight: "600",
    fontSize: 13,
    color: c.lavender,
    textAlign: "center",
  },
  paint: {
    borderWidth: 1,
    borderColor: c.lavender,
    borderRadius: 14,
    padding: 16,
  },
});
