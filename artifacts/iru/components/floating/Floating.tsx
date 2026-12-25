import { AgentPanel } from "./AgentPanel";
import React, { createContext, useContext, useEffect, useState } from "react";
import {
  AppState,
  Linking,
  Modal,
  PermissionsAndroid,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
  Alert,
} from "react-native";
import { randomUUID } from "expo-crypto";
import { createDeviceKey } from "@workspace/api-client-react";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Btn, Card, ui } from "../ui";
import colors from "@/constants/colors";
import { Mini } from "./Mini";
import { account, overlay, widget } from "./device";
import { initial, move, miniPage, type Avatar, type Layout } from "./state";
const c = colors.light;
type Controls = {
  avatar: Avatar | null;
  layout: Layout;
  select: (model: string, name: string) => void;
  change: (l: Layout) => void;
  menu: () => void;
  chat: () => void;
};
const Context = createContext<Controls | null>(null);
function warn(message: string) {
  if (Platform.OS === "web") window.alert(message);
  else Alert.alert("미니 아바타", message);
}
function clearExternal() {
  try {
    overlay?.clear();
    widget?.clear();
  } catch {
    warn("외부 표시를 해제하지 못했습니다. 기기 설정을 확인하세요.");
  }
}
export function Floating({
  user,
  ready,
  children,
}: {
  user?: string | null;
  // False until sign-in state is known, so a running avatar is not removed early.
  ready: boolean;
  children: React.ReactNode;
}) {
  const store = React.useMemo(() => (user ? account(user) : null), [user]);
  const [avatar, setAvatar] = useState<Avatar | null>(null),
    [layout, setLayout] = useState(initial);
  const [talk, setTalk] = useState(false);
  const chat = () => {
    setPanel(false);
    setTalk(true);
  };
  const [panel, setPanel] = useState(false),
    [confirm, setConfirm] = useState(false),
    [note, setNote] = useState("");
  const [active, setActive] = useState(
    AppState.currentState == null || AppState.currentState === "active",
  );
  const current = React.useRef<Avatar | null>(null);
  function publish(a: Avatar) {
    if (widget && a.preview)
      try {
        widget.publish(a.id, a.preview.split(",")[1]);
      } catch {
        warn("위젯 공유 그룹을 확인하세요.");
      }
  }
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      setActive(s === "active");
      if (s === "active" && overlay) {
        if (!overlay.allowed()) {
          overlay.stop();
          setNote("다른 앱 위에 표시 권한이 꺼져 있습니다.");
        } else setNote("");
      }
    });
    try {
      if (!ready) return () => sub.remove();
      const owner = overlay?.owner();
      if (owner && owner !== user) overlay?.clear();
      const saved = store?.load();
      if (saved?.avatar) {
        current.current = saved.avatar;
        setLayout(saved.layout);
        setAvatar(saved.avatar);
        if (saved.layout.mode === "off") clearExternal();
        else if (saved.avatar.preview) publish(saved.avatar);
        else widget?.clear();
      } else clearExternal();
    } catch {
      clearExternal();
      warn("저장한 아바타를 읽지 못했습니다. 다시 선택하세요.");
    }
    return () => {
      sub.remove();
      current.current = null;
      // The Android avatar stays on screen after the app closes.
      try {
        widget?.clear();
      } catch {
        /* The OS refreshes the iOS widget later. */
      }
    };
  }, [store, ready]);
  function change(next: Layout) {
    if (next.mode === "off") {
      clearExternal();
      setPanel(false);
    } else if (next.mode === "open") {
      overlay?.stop();
      if (layout.mode === "off" && avatar && current.current === avatar)
        publish(avatar);
    }
    setLayout(next);
    try {
      store?.position(next);
    } catch {
      warn("위치를 저장하지 못했습니다.");
    }
  }
  function select(model: string, name: string) {
    if (!store) return;
    try {
      const next = { model, name, id: randomUUID() };
      store.save(next);
      clearExternal();
      current.current = next;
      setAvatar(next);
      change({ ...layout, mode: "open" });
      setNote("");
    } catch {
      warn("아바타를 저장하지 못했습니다. 기기의 저장 공간을 확인하세요.");
    }
  }
  function preview(png: string) {
    if (
      !avatar ||
      current.current !== avatar ||
      avatar.preview ||
      typeof png !== "string" ||
      !/^data:image\/png;base64,/.test(png) ||
      png.length > 1000000
    )
      return;
    const next = { ...avatar, preview: png };
    current.current = next;
    setAvatar(next);
    if (layout.mode !== "off") publish(next);
    try {
      store?.save(next);
    } catch {
      warn("미리보기를 저장하지 못했습니다.");
    }
  }
  async function start() {
    if (!overlay || !avatar) return;
    try {
      if (!overlay.allowed()) {
        setNote("설정에서 이루 스튜디오를 허용한 뒤 다시 시작하세요.");
        overlay?.settings();
        return;
      }
      if (
        Number(Platform.Version) >= 33 &&
        (await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
        )) !== "granted"
      ) {
        setNote("종료 알림을 허용해야 시작할 수 있습니다.");
        return;
      }
      // Lets the avatar receive agent messages on its own, without the app.
      const link = await createDeviceKey().catch(() => null);
      if (current.current?.id !== avatar.id || !user) return;
      overlay.start(user, {
        id: avatar.id,
        html: miniPage(avatar.model, false),
        size: layout.size,
        dock: layout.dock,
        server: `https://${process.env.EXPO_PUBLIC_DOMAIN}`,
        key: link?.key ?? "",
        preview: avatar.preview ?? "",
      });
      change({ ...layout, mode: "hidden" });
      setPanel(false);
      setNote("");
      if (!link)
        warn(
          "에이전트 연결 없이 표시를 시작했습니다. 인터넷 연결 후 다시 시작하세요.",
        );
    } catch {
      setNote("시작하지 못했습니다. 표시 권한과 알림 설정을 확인하세요.");
    }
  }
  const menu = () => {
    setConfirm(false);
    setPanel(true);
  };
  return (
    <Context.Provider value={{ avatar, layout, change, select, menu, chat }}>
      {children}
      {active && avatar && layout.mode !== "off" && (
        <Mini
          key={avatar.id}
          avatar={avatar}
          layout={layout}
          change={change}
          onPreview={preview}
          menu={menu}
        />
      )}
      {(avatar || talk) && (
        <Modal
          visible={panel || talk}
          transparent
          animationType="fade"
          onRequestClose={() => {
            setPanel(false);
            setTalk(false);
          }}
        >
          {talk && user ? (
            <AgentPanel user={user} close={() => setTalk(false)} />
          ) : (
            avatar && (
              <View
                style={{
                  flex: 1,
                  backgroundColor: c.dim,
                  justifyContent: "center",
                  padding: 22,
                }}
              >
                <ScrollView
                  style={{
                    maxHeight: "84%",
                    backgroundColor: c.surface,
                    borderRadius: 22,
                    width: "100%",
                    maxWidth: 410,
                    alignSelf: "center",
                  }}
                  contentContainerStyle={{ padding: 20, gap: 12 }}
                >
                  <Text style={ui.title}>{avatar.name}</Text>
                  <Btn title="AI 에이전트와 대화" onPress={chat} />
                  <Text style={ui.meta}>
                    앱 안에서 끌어 이동하고 탭해서 설정하세요.
                  </Text>
                  <View style={{ flexDirection: "row", gap: 8 }}>
                    {[96, 120, 144, 168].map((size, i) => (
                      <Pressable
                        testID={"size-" + size}
                        key={size}
                        onPress={() => change({ ...layout, size })}
                        style={{
                          flex: 1,
                          backgroundColor:
                            size === layout.size ? c.glow : c.base,
                          paddingVertical: 12,
                          borderRadius: 12,
                        }}
                      >
                        <Text style={{ color: c.ink, textAlign: "center" }}>
                          {["작게", "기본", "크게", "최대"][i]}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                  <Btn
                    title={"가장자리 고정 · " + (layout.dock ? "켜짐" : "꺼짐")}
                    kind="quiet"
                    onPress={() =>
                      change(
                        move(
                          { ...layout, dock: !layout.dock },
                          0,
                          0,
                          1,
                          1,
                          true,
                        ),
                      )
                    }
                  />
                  <Btn
                    title={
                      layout.mode === "open"
                        ? "미니창 숨기기"
                        : "미니창 다시 열기"
                    }
                    onPress={() => {
                      overlay?.stop();
                      change({
                        ...layout,
                        mode: layout.mode === "open" ? "hidden" : "open",
                      });
                      setPanel(false);
                    }}
                  />
                  {overlay ? (
                    <>
                      <Text style={ui.meta}>
                        Android · 앱을 닫아도 아바타가 다른 앱 위에 남아
                        연결한 에이전트의 말을 전합니다. 한 번 시작하면 홈
                        화면의 '이루 아바타' 위젯으로 켜고 끌 수 있습니다.
                        표시 권한과 종료 알림이 필요합니다. 변경한 크기와
                        고정은 다시 시작하면 적용됩니다.
                      </Text>
                      <Btn title="다른 앱 위에 표시 시작" onPress={start} />
                      <Btn
                        kind="quiet"
                        title="외부 표시 중지"
                        onPress={() => {
                          overlay?.stop();
                          setNote("외부 표시를 중지했습니다.");
                        }}
                      />
                      <Btn
                        kind="quiet"
                        title="표시 권한 관리"
                        onPress={() => {
                          try {
                            overlay?.settings();
                          } catch {
                            setNote("기기 설정에서 표시 권한을 확인하세요.");
                          }
                        }}
                      />
                      {!!note && (
                        <>
                          <Text style={ui.meta}>{note}</Text>
                          <Btn
                            title="앱 설정 열기"
                            kind="quiet"
                            onPress={() =>
                              void Linking.openSettings().catch(() =>
                                setNote("기기 설정을 직접 열어 주세요."),
                              )
                            }
                          />
                        </>
                      )}
                    </>
                  ) : (
                    <Text style={ui.meta}>
                      {widget
                        ? "홈 화면에서 이루 위젯을 추가하세요. 정지 이미지를 누르면 미니창과 AI 대화가 열립니다."
                        : "이 미리보기에서는 앱 안에서만 사용할 수 있습니다."}
                      {Platform.OS === "ios"
                        ? " iOS는 다른 앱 위 자유 이동과 위젯 상시 실시간 재생을 지원하지 않습니다. 미니창을 숨겨도 위젯은 유지됩니다."
                        : ""}
                    </Text>
                  )}
                  <Btn
                    title="모든 표시 종료"
                    kind="quiet"
                    onPress={() => change({ ...layout, mode: "off" })}
                  />
                  <Btn
                    title={
                      confirm ? "이 기기에서 삭제 확인" : "저장한 아바타 삭제"
                    }
                    kind="danger"
                    onPress={() => {
                      if (!confirm) return setConfirm(true);
                      clearExternal();
                      current.current = null;
                      setAvatar(null);
                      setPanel(false);
                      try {
                        store?.remove();
                      } catch {
                        warn("기기 저장본을 삭제하지 못했습니다.");
                      }
                    }}
                  />
                  <Btn
                    title="닫기"
                    kind="quiet"
                    onPress={() => setPanel(false)}
                  />
                </ScrollView>
              </View>
            )
          )}
        </Modal>
      )}
    </Context.Provider>
  );
}
export function AvatarSelection({
  model,
  name,
}: {
  model: string;
  name: string;
}) {
  const controls = useContext(Context);
  return (
    controls && (
      <Btn
        title={
          controls.avatar?.model === model
            ? "현재 아바타 설정"
            : "현재 아바타로 선택 · 미니창 열기"
        }
        onPress={() =>
          controls.avatar?.model === model
            ? controls.menu()
            : controls.select(model, name)
        }
      />
    )
  );
}
export function AvatarSettings() {
  const controls = useContext(Context);
  return (
    <Card>
      <Text style={ui.label}>미니 아바타</Text>
      {controls && (
        <Btn title="AI 에이전트 · 대화와 연결" onPress={controls.chat} />
      )}
      {controls?.avatar ? (
        <>
          <Text style={ui.meta}>{controls.avatar.name}</Text>
          <Btn
            title="미니창 다시 열기"
            onPress={() => {
              overlay?.stop();
              controls.change({ ...controls.layout, mode: "open" });
            }}
          />
          <Btn title="표시 설정 및 삭제" kind="quiet" onPress={controls.menu} />
        </>
      ) : (
        <Text style={ui.meta}>
          만들기에서 생성한 라이브 아바타를 선택하세요.
        </Text>
      )}
    </Card>
  );
}
export function WidgetLink() {
  const { avatar: id } = useLocalSearchParams<{ avatar?: string }>();
  const controls = useContext(Context);
  const router = useRouter();
  useEffect(() => {
    if (!id || !controls?.avatar) return;
    if (id === controls.avatar.id && controls.layout.mode !== "off") {
      controls.chat();
      // Opening the in-app window would end the avatar running over other apps.
      if (controls.layout.mode === "hidden" && !overlay?.running())
        controls.change({ ...controls.layout, mode: "open" });
    }
    router.setParams({ avatar: undefined });
  }, [id, controls?.avatar?.id]);
  return null;
}
