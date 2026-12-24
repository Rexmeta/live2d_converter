import React from "react";
import { Platform } from "react-native";
import { WebView } from "react-native-webview";

// The server embeds only escaped JSON data and the local, versioned player script.
export const MotionPlayer = React.memo(function MotionPlayer({
  html,
}: {
  html: string;
}) {
  if (Platform.OS === "web")
    return (
      <iframe
        title="Iru Motion · 음성 및 동작 제어"
        allow="microphone"
        style={{ border: 0, width: "100%", height: "100%" }}
        srcDoc={html}
      />
    );
  return (
    <WebView
      originWhitelist={["*"]}
      source={{ html, baseUrl: `https://${process.env.EXPO_PUBLIC_DOMAIN}/` }}
      style={{ flex: 1, backgroundColor: "#10101b" }}
      allowsInlineMediaPlayback
      mediaPlaybackRequiresUserAction={false}
      nestedScrollEnabled
    />
  );
});
