import React, { useRef, useState } from "react";
import {
  Image,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import Svg, { Path } from "react-native-svg";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { PuppetParts, PuppetReview } from "@workspace/api-client-react";
import { Btn, ui } from "./ui";
import colors from "@/constants/colors";

const c = colors.light;
// Rig canvas size used by the server.
const W = 1024,
  H = 1200;
type Point = number[];
type Tab = "leftEye" | "rightEye" | "mouth";
const tabs: [Tab, string][] = [
  ["leftEye", "화면 왼쪽 눈"],
  ["rightEye", "화면 오른쪽 눈"],
  ["mouth", "입술"],
];

// The same closed Catmull-Rom curve the server cuts along.
function curve(points: Point[]) {
  const n = points.length;
  let d = `M${points[0][0]} ${points[0][1]}`;
  for (let i = 0; i < n; i++) {
    const [a, b, e, f] = [-1, 0, 1, 2].map((k) => points[(i + k + n) % n]);
    d += `C${b[0] + (e[0] - a[0]) / 6} ${b[1] + (e[1] - a[1]) / 6} ${e[0] - (f[0] - b[0]) / 6} ${e[1] - (f[1] - b[1]) / 6} ${e[0]} ${e[1]}`;
  }
  return d + "Z";
}

// The area around one part, fixed while dragging so the picture does not jump.
function zone(points: Point[]) {
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1]);
  const w = (Math.max(...xs) - Math.min(...xs)) * 1.6;
  const h = Math.max((Math.max(...ys) - Math.min(...ys)) * 1.8, w * 0.7);
  return {
    x: (Math.max(...xs) + Math.min(...xs) - w) / 2,
    y: (Math.max(...ys) + Math.min(...ys) - h) / 2,
    w,
    h,
  };
}

function Handle({
  point,
  scale,
  origin,
  seam,
  label,
  move,
}: {
  point: Point;
  scale: number;
  origin: { x: number; y: number };
  seam?: boolean;
  label: string;
  move: (p: Point) => void;
}) {
  const latest = useRef({ point, scale, move });
  latest.current = { point, scale, move };
  const start = useRef(point);
  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        start.current = latest.current.point;
      },
      onPanResponderMove: (_, g) => {
        const { scale, move } = latest.current;
        const clamp = (v: number, max: number) =>
          Math.round(Math.max(0, Math.min(max - 1, v)) * 10) / 10;
        move([
          clamp(start.current[0] + g.dx / scale, W),
          clamp(start.current[1] + g.dy / scale, H),
        ]);
      },
    }),
  ).current;
  return (
    <View
      {...responder.panHandlers}
      accessibilityLabel={label}
      testID={label}
      style={[
        s.handle,
        {
          left: (point[0] - origin.x) * scale - 12,
          top: (point[1] - origin.y) * scale - 12,
        },
        Platform.OS === "web" && ({ cursor: "grab" } as object),
      ]}
    >
      <View style={[s.dot, seam && s.seamDot]} />
    </View>
  );
}

export function PartsEditor({
  review,
  cost,
  onChange,
  onConfirm,
  onRedraw,
  onClose,
}: {
  review: PuppetReview & { auto: PuppetParts };
  cost: string;
  onChange: (parts: PuppetParts) => void;
  onConfirm: () => void;
  onRedraw: () => void;
  onClose: () => void;
}) {
  const inset = useSafeAreaInsets();
  const screen = useWindowDimensions();
  const [tab, setTab] = useState<Tab>("leftEye");
  const { parts, auto } = review;
  const area = zone(auto[tab]);
  const width = Math.min(screen.width - 32, 520, (screen.height * 0.5 * area.w) / area.h);
  const scale = width / area.w;
  const points = parts[tab];
  const set = (key: keyof PuppetParts, index: number, p: Point) =>
    onChange({
      ...parts,
      [key]: parts[key].map((old, i) => (i === index ? p : old)),
    });
  const seam = [parts.mouth[0], ...parts.seam, parts.mouth[6]];
  return (
    <Modal visible animationType="fade" onRequestClose={onClose}>
      <ScrollView
        style={{ backgroundColor: c.night }}
        contentContainerStyle={{
          alignItems: "center",
          gap: 14,
          padding: 16,
          paddingTop: Platform.OS === "web" ? 67 : inset.top + 12,
          paddingBottom: Math.max(inset.bottom, 34) + 16,
        }}
      >
        <Text style={ui.title}>눈·입 윤곽 확정</Text>
        <Text style={[ui.meta, s.center]}>
          점을 끌어 속눈썹을 포함한 눈과 입술의 실제 가장자리에 맞추세요. 선
          안쪽만 움직입니다.
          {tab === "mouth"
            ? " 노란 점은 윗입술과 아랫입술이 벌어지는 선입니다."
            : ""}
        </Text>
        <View style={s.tabs}>
          {tabs.map(([id, label]) => (
            <Pressable
              key={id}
              testID={`part-${id}`}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === id }}
              onPress={() => setTab(id)}
              style={[s.tab, tab === id && s.selected]}
            >
              <Text style={[s.tabText, tab === id && { color: c.night }]}>
                {label}
              </Text>
            </Pressable>
          ))}
        </View>
        <View style={{ width, height: area.h * scale }}>
          <View style={s.picture}>
            <Image
              source={{ uri: `data:image/png;base64,${review.image}` }}
              style={{
                position: "absolute",
                left: -area.x * scale,
                top: -area.y * scale,
                width: W * scale,
                height: H * scale,
              }}
            />
            <Svg
              width={width}
              height={area.h * scale}
              viewBox={`${area.x} ${area.y} ${area.w} ${area.h}`}
              pointerEvents="none"
              style={{ position: "absolute", left: 0, top: 0 }}
            >
              <Path d={curve(points)} stroke={c.accent2} strokeWidth={1.5 / scale} fill="none" />
              {tab === "mouth" && (
                <Path
                  d={"M" + seam.map((p) => p.join(" ")).join("L")}
                  stroke="#FFD43B"
                  strokeWidth={1.5 / scale}
                  fill="none"
                />
              )}
            </Svg>
          </View>
          {points.map((p, i) => (
            <Handle
              key={`${tab}-${i}`}
              label={`${tab}-point-${i}`}
              point={p}
              scale={scale}
              origin={area}
              move={(next) => set(tab, i, next)}
            />
          ))}
          {tab === "mouth" &&
            parts.seam.map((p, i) => (
              <Handle
                key={`seam-${i}`}
                label={`seam-point-${i}`}
                seam
                point={p}
                scale={scale}
                origin={area}
                move={(next) => set("seam", i, next)}
              />
            ))}
        </View>
        <View style={s.actions}>
          <Btn
            title="이 부분을 자동 위치로"
            kind="quiet"
            onPress={() =>
              onChange({
                ...parts,
                [tab]: auto[tab],
                ...(tab === "mouth" ? { seam: auto.seam } : {}),
              })
            }
          />
          <Btn testID="parts-confirm" title="확정하고 아바타 생성" onPress={onConfirm} />
          <Btn title="나중에 하기" kind="quiet" onPress={onClose} />
          <Btn title={`정자세 다시 그리기 · ${cost}`} kind="quiet" onPress={onRedraw} />
        </View>
      </ScrollView>
    </Modal>
  );
}

const s = StyleSheet.create({
  center: { textAlign: "center", maxWidth: 520 },
  tabs: { flexDirection: "row", gap: 7 },
  tab: {
    minHeight: 40,
    justifyContent: "center",
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: c.surface,
  },
  selected: { backgroundColor: c.lavender },
  tabText: { color: c.ink, fontSize: 13, fontWeight: "600" },
  picture: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    overflow: "hidden",
    borderRadius: 14,
    backgroundColor: c.surface,
  },
  handle: {
    position: "absolute",
    width: 24,
    height: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  dot: {
    width: 9,
    height: 9,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: "#FFFFFF",
    backgroundColor: c.accent2,
  },
  seamDot: { backgroundColor: "#FFD43B" },
  actions: { alignSelf: "stretch", gap: 8 },
});
