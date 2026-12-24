import React, { useState } from "react";
import {
  View,
  Text,
  Pressable,
  Modal,
  Image,
  ScrollView,
  StyleSheet,
} from "react-native";
import type { PuppetResultHistoryItem as Entry } from "@workspace/api-client-react";
import colors from "@/constants/colors";
const c = colors.light;
const source = (entry: Entry) => ({
  uri: `data:image/jpeg;base64,${entry.image}`,
});
export function GenerationLog({
  entries,
  advice,
}: {
  entries: Entry[];
  advice: string;
}) {
  const [selected, setSelected] = useState<Entry>();
  const [all, setAll] = useState(false);
  const pictures = entries.filter((e) => e.image);
  const aligned = pictures.find((e) => e.text.startsWith("정렬 원본"));
  const original =
    aligned ?? pictures.find((e) => e.text.startsWith("외형 참고"));
  const neutral = pictures.find((e) => e.text.startsWith("코드 기본 포즈"));
  const baseline = pictures.find((e) => e.text.startsWith("기존 결과"));
  const extras =
    original && neutral
      ? pictures.filter(
          (e) => e !== original && e !== neutral && e !== baseline,
        )
      : pictures;
  return (
    <View style={s.panel}>
      <View style={s.row}>
        <Text style={s.heading}>생성 기록</Text>
        <Text style={s.time}>최근 순</Text>
      </View>
      {advice ? <Text style={s.guide}>대처 방법 · {advice}</Text> : null}
      {original && neutral && (
        <View style={s.row}>
          {(baseline ? [original, baseline, neutral] : [original, neutral]).map(
            (entry, index) => (
              <Pressable
                key={index}
                testID={`compare-${index}`}
                accessibilityRole="button"
                style={{ flex: 1 }}
                onPress={() => setSelected(entry)}
              >
                <Image
                  source={source(entry)}
                  resizeMode="contain"
                  style={s.compare}
                />
                <Text style={s.caption}>
                  {baseline
                    ? [aligned ? "정렬 원본" : "원본", "기존", "실험"][index]
                    : index
                      ? "기본 자세"
                      : "원본"}{" "}
                  · 확대
                </Text>
              </Pressable>
            ),
          )}
        </View>
      )}
      {entries.some((e) => e.text.includes("하체 전체")) && (
        <Text style={s.error}>
          하체 추정 · 다리 비율과 신발은 원본과 다를 수 있어요. ‘의상 다시
          설정’에서 변경하세요.
        </Text>
      )}
      {extras.length > 0 && (
        <ScrollView horizontal contentContainerStyle={{ gap: 10 }}>
          {extras.map((e, i) => (
            <Pressable
              key={i}
              testID={`sheet-${i}`}
              accessibilityRole="button"
              accessibilityLabel={`${e.text} 확대`}
              onPress={() => setSelected(e)}
            >
              <Image
                source={source(e)}
                style={[s.image, e.warning && { borderColor: c.alert }]}
                resizeMode="contain"
              />
              <Text style={[s.caption, e.warning && s.error]}>
                {e.text.split(/ · |:/)[0]} {i + 1}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
      {entries
        .slice(all ? 0 : -4)
        .reverse()
        .map((e, i) => (
          <View key={i} style={s.row}>
            <Text style={s.time}>
              {new Date(e.at).toTimeString().slice(0, 8)}
            </Text>
            <Text selectable style={[s.line, e.warning && s.error]}>
              {e.text}
            </Text>
          </View>
        ))}
      {entries.length > 4 && (
        <Pressable
          testID="log-toggle"
          accessibilityRole="button"
          onPress={() => setAll(!all)}
        >
          <Text style={s.toggle}>
            {all ? "접기" : `전체 기록 보기 (${entries.length})`}
          </Text>
        </Pressable>
      )}
      {selected && (
        <Modal
          transparent
          visible
          onRequestClose={() => setSelected(undefined)}
        >
          <Pressable
            testID="sheet-close"
            accessibilityRole="button"
            onPress={() => setSelected(undefined)}
            style={s.overlay}
          >
            <Image
              source={source(selected)}
              resizeMode="contain"
              style={{ width: "100%", aspectRatio: 1, maxHeight: "65%" }}
            />
            <Text style={s.guide}>{selected.text}</Text>
            <Text style={s.toggle}>닫기</Text>
          </Pressable>
        </Modal>
      )}
    </View>
  );
}
const s = StyleSheet.create({
  panel: {
    padding: 15,
    borderRadius: 18,
    gap: 10,
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: c.line,
  },
  row: { flexDirection: "row", gap: 10, justifyContent: "space-between" },
  heading: { color: c.ink, fontSize: 16, fontWeight: "700" },
  time: {
    color: c.soft,
    fontVariant: ["tabular-nums"],
    fontSize: 12,
    lineHeight: 20,
  },
  line: { flex: 1, color: c.ink, fontSize: 14, lineHeight: 20 },
  error: { color: c.alert },
  compare: {
    width: "100%",
    aspectRatio: 0.78,
    borderRadius: 12,
    backgroundColor: c.base,
  },
  image: {
    width: 94,
    height: 94,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: c.line,
  },
  caption: { fontSize: 12, color: c.soft, textAlign: "center", marginTop: 5 },
  guide: { color: c.ink, fontSize: 14, lineHeight: 21 },
  toggle: {
    color: c.lavender,
    fontWeight: "600",
    paddingVertical: 8,
    textAlign: "center",
  },
  overlay: {
    flex: 1,
    padding: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: c.night,
    gap: 16,
  },
});
