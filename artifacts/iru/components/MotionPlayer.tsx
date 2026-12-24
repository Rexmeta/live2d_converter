import React from "react";
import { useFocusEffect } from "expo-router";
import { Platform } from "react-native";
import { WebView } from "react-native-webview";

// The server embeds only escaped JSON data and the local, versioned player script.
export const MotionPlayer = React.memo(function MotionPlayer({
  html,
}: {
  html: string;
}) {
  const web = React.useRef<HTMLIFrameElement>(null);
  const native = React.useRef<{
    injectJavaScript(script: string): void;
  } | null>(null);
  useFocusEffect(
    React.useCallback(
      () => () => {
        if (Platform.OS === "web")
          web.current?.contentWindow?.postMessage("iru-stop-inputs", "*");
        else
          native.current?.injectJavaScript(
            "window.IruMotion?.pause(true);true;",
          );
      },
      [],
    ),
  );
  if (Platform.OS === "web")
    return (
      <iframe
        ref={web}
        title="Iru Scene · 음성 및 동작 제어"
        allow="microphone; camera"
        style={{ border: 0, width: "100%", height: "100%" }}
        srcDoc={html}
      />
    );
  return (
    <WebView
      ref={(instance) => {
        native.current = instance;
      }}
      originWhitelist={["*"]}
      source={{ html, baseUrl: `https://${process.env.EXPO_PUBLIC_DOMAIN}/` }}
      style={{ flex: 1, backgroundColor: "#10101b" }}
      allowsInlineMediaPlayback
      mediaPlaybackRequiresUserAction={false}
      nestedScrollEnabled
    />
  );
});
