import React, { useRef } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { dragStart, move } from "./landmarks";

type Props = {
  width: number;
  height: number;
  points: number[];
  active: number;
  onChange: (points: number[], index: number) => void;
};
export function LandmarkSurface({
  width,
  height,
  points,
  active,
  onChange,
}: Props) {
  const drag = useRef<ReturnType<typeof dragStart>>(null);
  const id = useRef<number | null>(null);
  const origin = useRef([0, 0]);
  function update(x: number, y: number, start = false, release = false) {
    if (start) origin.current = [x, y];
    if (
      release &&
      drag.current?.index === active &&
      Math.hypot(
        (x - origin.current[0]) * width,
        (y - origin.current[1]) * height,
      ) < 2
    ) {
      drag.current.dx = drag.current.dy = 0;
    }
    if (start) drag.current = dragStart(points, active, x, y, width, height);
    if (drag.current && Number.isFinite(x) && Number.isFinite(y))
      onChange(move(points, drag.current, x, y), drag.current.index);
  }
  function end() {
    drag.current = null;
    id.current = null;
  }
  if (Platform.OS === "web") {
    const shift = (e: React.PointerEvent<HTMLDivElement>, start = false) => {
      const rect = e.currentTarget.getBoundingClientRect();
      if (rect.width && rect.height)
        update(
          (e.clientX - rect.left) / rect.width,
          (e.clientY - rect.top) / rect.height,
          start,
          e.type === "pointerup",
        );
    };
    return (
      <div
        data-testid="landmark-surface"
        style={{
          position: "absolute",
          inset: 0,
          cursor: "crosshair",
          touchAction: "none",
          userSelect: "none",
        }}
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0) return;
          e.preventDefault();
          id.current = e.pointerId;
          e.currentTarget.setPointerCapture(e.pointerId);
          shift(e, true);
        }}
        onPointerMove={(e) => {
          if (id.current === e.pointerId) shift(e);
        }}
        onPointerUp={(e) => {
          if (id.current === e.pointerId) {
            shift(e);
            end();
          }
        }}
        onLostPointerCapture={end}
        onPointerCancel={end}
      />
    );
  }
  return (
    <View
      testID="landmark-surface"
      style={StyleSheet.absoluteFill}
      onStartShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={({ nativeEvent: e }) =>
        update(e.locationX / width, e.locationY / height, true)
      }
      onResponderMove={({ nativeEvent: e }) =>
        update(e.locationX / width, e.locationY / height)
      }
      onResponderRelease={({ nativeEvent: e }) => {
        update(e.locationX / width, e.locationY / height, false, true);
        end();
      }}
      onResponderTerminate={end}
    />
  );
}
