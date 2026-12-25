import React from "react";
import { useFocusEffect } from "expo-router";
import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import { WebView } from "react-native-webview";
import { useAuth } from "@clerk/expo";
import {
  getGetVoiceQueryKey,
  synthesize,
  useGetVoice,
  type VoiceChoice,
} from "@workspace/api-client-react";
import { shareMovie } from "./studioFiles";
import { speechPanel } from "./speechPanel";
import { geminiVoiceKeyStorageName } from "@/lib/geminiVoiceKey";
import colors from "@/constants/colors";

export const voiceKey = (id: string) => [...getGetVoiceQueryKey(), id];
export const MotionPlayer = React.memo(function MotionPlayer({
  html,
}: {
  html: string;
}) {
  const { userId } = useAuth();
  const voice = useGetVoice({
    query: { queryKey: voiceKey(userId ?? ""), enabled: !!userId },
  });
  const selection = userId ? voice.data?.selection : undefined;
  return (
    <SpeechFrame
      key={userId + JSON.stringify(selection)}
      html={html}
      selection={selection}
      userId={userId ?? undefined}
    />
  );
});

type Message = {
  type: string;
  id?: number;
  cancel?: number;
  text?: string;
  requestId?: string;
};
export function SpeechFrame({
  html = "",
  selection,
  userId,
}: {
  html?: string;
  selection?: VoiceChoice;
  userId?: string;
}) {
  const web = React.useRef<HTMLIFrameElement>(null);
  const native = React.useRef<{
    injectJavaScript(script: string): void;
  } | null>(null);
  const active = React.useRef(false);
  const sharing = React.useRef(false);
  const pending = React.useRef<{
    id: number;
    controller: AbortController;
  } | null>(null);
  const content = React.useMemo(
    () => speechPanel(html, selection),
    [html, selection],
  );
  const source = React.useMemo(
    () => ({
      html: content,
      baseUrl: `https://${process.env.EXPO_PUBLIC_DOMAIN}/`,
    }),
    [content],
  );
  useFocusEffect(
    React.useCallback(() => {
      active.current = true;
      return () => {
        active.current = false;
        pending.current?.controller.abort();
        pending.current = null;
        if (Platform.OS === "web")
          web.current?.contentWindow?.postMessage(
            "iru-stop-inputs",
            window.origin,
          );
        else
          native.current?.injectJavaScript(
            "if(window.IruMotion)IruMotion.pause(true);else stopAudio();true;",
          );
      };
    }, []),
  );
  const handle = React.useCallback(
    async (message: Message) => {
      if (!active.current || !selection || message?.type !== "iru-speech")
        return;
      const { id, text, cancel } = message;
      if (cancel && pending.current?.id === cancel) {
        pending.current.controller.abort();
        pending.current = null;
        return;
      }
      if (
        !id ||
        !Number.isSafeInteger(id) ||
        typeof text !== "string" ||
        typeof message.requestId !== "string" ||
        pending.current
      )
        return;
      const controller = new AbortController();
      pending.current = { id, controller };
      const respond = (
        result: { wav: string } | { error: string; retryable?: boolean },
      ) => {
        if (controller.signal.aborted || !active.current) return;
        const payload = { type: "iru-speech-result", id, ...result };
        if (Platform.OS === "web")
          web.current?.contentWindow?.postMessage(payload, window.origin);
        else
          native.current?.injectJavaScript(
            `window.receiveSpeech?.(${JSON.stringify(payload)});true;`,
          );
      };
      try {
        const headers: Record<string, string> = {
          "Idempotency-Key": message.requestId,
        };
        if (selection.provider === "gemini") {
          if (Platform.OS === "web" || !userId) {
            throw new Error(
              "이루 모바일 앱에서 Gemini 키를 저장하거나 OpenAI 음성을 선택하세요.",
            );
          }
          const apiKey = await SecureStore.getItemAsync(
            geminiVoiceKeyStorageName(userId),
          );
          if (!apiKey) {
            throw new Error(
              "이 기기에 Gemini API 키가 없습니다. 음성 설정에서 키를 저장하거나 OpenAI 음성을 선택하세요.",
            );
          }
          headers["x-gemini-api-key"] = apiKey;
        }
        respond(
          await synthesize(
            {
              text,
              selection,
              mode: html ? "avatar" : "preview",
              confirmed: true,
            },
            { signal: controller.signal, headers },
          ),
        );
      } catch (e) {
        const status = (e as { status?: number })?.status;
        respond({
          error:
            (e as { data?: { message?: string } })?.data?.message ??
            (e instanceof Error
              ? e.message
              : "연결을 확인하고 다시 시도하세요."),
          retryable: status === 429 || status === 502,
        });
      } finally {
        if (pending.current?.controller === controller) pending.current = null;
      }
    },
    [html, selection, userId],
  );
  React.useEffect(() => {
    if (Platform.OS !== "web") return;
    const listen = (e: MessageEvent) => {
      if (e.source === web.current?.contentWindow && e.origin === window.origin)
        void handle(e.data);
    };
    window.addEventListener("message", listen);
    return () => window.removeEventListener("message", listen);
  }, [handle]);
  if (Platform.OS === "web")
    return (
      <iframe
        ref={web}
        title={html ? "Iru Scene · 음성 및 동작 제어" : "음성 미리듣기"}
        allow={
          html
            ? "microphone; camera; autoplay; display-capture; web-share"
            : "autoplay"
        }
        style={{ border: 0, width: "100%", height: "100%" }}
        srcDoc={content}
      />
    );
  return (
    <WebView
      ref={(instance) => {
        native.current = instance;
      }}
      originWhitelist={["*"]}
      source={source}
      onMessage={(e) => {
        try {
          const msg = JSON.parse(e.nativeEvent.data);
          if (
            html &&
            msg?.type === "iru-movie" &&
            active.current &&
            !sharing.current &&
            typeof msg.data === "string"
          ) {
            sharing.current = true;
            void shareMovie(msg.mime, msg.data)
              .catch(() =>
                native.current?.injectJavaScript(
                  "document.getElementById('filmNote').textContent='공유할 수 없습니다. 저장 공간과 권한을 확인하세요.';true;",
                ),
              )
              .finally(() => {
                sharing.current = false;
              });
          } else void handle(msg);
        } catch {
          /* Ignore unrelated WebView messages. */
        }
      }}
      style={{
        flex: 1,
        backgroundColor: html ? colors.light.night : colors.light.base,
      }}
      allowsInlineMediaPlayback
      mediaPlaybackRequiresUserAction={false}
      nestedScrollEnabled
    />
  );
}
