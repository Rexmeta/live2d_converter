import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  PanResponder,
  Platform,
  View,
  useWindowDimensions,
  Pressable,
  StyleSheet,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import colors from "@/constants/colors";
import { miniPage, move, type Avatar, type Layout } from "./state";
const c = colors.light;
const Frame = React.memo(function Frame({
  avatar,
  onPreview,
}: {
  avatar: Avatar;
  onPreview: (png: string) => void;
}) {
  const ref = useRef<HTMLIFrameElement>(null);
  const source = useMemo(
    () => ({ html: miniPage(avatar.model, !avatar.preview) }),
    [avatar.model, avatar.id],
  );
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const receive = (e: MessageEvent) => {
      if (e.source === ref.current?.contentWindow) onPreview(e.data);
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [onPreview]);
  return Platform.OS === "web" ? (
    <iframe
      sandbox="allow-scripts"
      title="미니 아바타"
      ref={ref}
      style={{
        width: "100%",
        height: "100%",
        border: 0,
        pointerEvents: "none",
      }}
      srcDoc={source.html}
    />
  ) : (
    <WebView
      source={source}
      originWhitelist={["*"]}
      scrollEnabled={false}
      onMessage={(e) => onPreview(e.nativeEvent.data)}
    />
  );
});
export function Mini({
  avatar,
  layout,
  change,
  onPreview,
  menu,
}: {
  avatar: Avatar;
  layout: Layout;
  change: (l: Layout) => void;
  onPreview: (png: string) => void;
  menu: () => void;
}) {
  const screen = useWindowDimensions(),
    inset = useSafeAreaInsets();
  const hidden = layout.mode === "hidden";
  const top = Math.max(inset.top, Platform.OS === "web" ? 67 : 6),
    left = inset.left + 5;
  const available = screen.height - top - inset.bottom - 64;
  const width = hidden
    ? 46
    : Math.max(
        46,
        Math.min(
          layout.size,
          available / 1.25,
          screen.width - left - inset.right - 5,
        ),
      );
  const height = hidden ? 46 : width * 1.25;
  const w = Math.max(0, screen.width - left - inset.right - 5 - width),
    h = Math.max(0, available - height);
  const [drag, setDrag] = useState<Layout | null>(null);
  const pos = drag ?? layout;
  const tap = () => (hidden ? change({ ...layout, mode: "open" }) : menu());
  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onPanResponderMove: (_, g) =>
          setDrag(move(layout, g.dx, g.dy, w, h, false)),
        onPanResponderTerminate: () => setDrag(null),
        onPanResponderRelease: (_, g) => {
          setDrag(null);
          if (Math.hypot(g.dx, g.dy) < 5) tap();
          else change(move(layout, g.dx, g.dy, w, h, true));
        },
      }),
    [layout, w, h, change, menu, hidden],
  );
  return (
    <View
      style={{
        position: "absolute",
        top: top + pos.y * h,
        left: left + pos.x * w,
        width,
        height,
        backgroundColor: c.base,
        borderRadius: 20,
        overflow: "hidden",
        borderWidth: 1,
        borderColor: c.lavender,
        elevation: 8,
        zIndex: 50,
      }}
    >
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          {
            justifyContent: "center",
            alignItems: hidden ? "center" : "stretch",
          },
        ]}
      >
        {hidden ? (
          <Feather name="maximize-2" size={20} color={c.lavender} />
        ) : (
          <Frame avatar={avatar} onPreview={onPreview} />
        )}
      </View>
      <View
        {...responder.panHandlers}
        accessible
        accessibilityRole="button"
        accessibilityLabel={hidden ? "아바타 다시 열기" : "아바타 이동 및 설정"}
        onAccessibilityTap={tap}
        testID="avatar-drag"
        style={{
          ...StyleSheet.absoluteFill,
          ...(Platform.OS === "web" ? { touchAction: "none" } : {}),
        }}
      />
      {!hidden && (
        <Pressable
          testID="avatar-menu"
          accessibilityLabel="아바타 설정"
          onPress={menu}
          style={{
            position: "absolute",
            right: 0,
            top: 0,
            padding: 9,
            backgroundColor: c.dim,
            borderBottomLeftRadius: 14,
          }}
        >
          <Feather name="more-horizontal" size={18} color={c.ink} />
        </Pressable>
      )}
    </View>
  );
}
