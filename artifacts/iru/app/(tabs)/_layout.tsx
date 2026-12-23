import { RemixDraft, type Draft } from "@/components/remixDraft";
import { useState } from "react";
import { useAuth } from "@clerk/expo";
import { Tabs } from "expo-router";
import { Feather } from "@expo/vector-icons";
import colors from "@/constants/colors";
const c = colors.light;

export default function Layout() {
  const { userId } = useAuth();
  return <StudioTabs key={userId || "visitor"} />;
}
function StudioTabs() {
  const [draft, setDraft] = useState<Draft>();
  return (
    <RemixDraft.Provider value={{ draft, setDraft }}>
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: c.lavender,
          tabBarInactiveTintColor: c.soft,
          tabBarStyle: { backgroundColor: c.surface, borderTopColor: c.line },
          sceneStyle: { backgroundColor: c.night },
        }}
      >
        <Tabs.Screen
          name="index"
          options={{
            title: "만들기",
            tabBarIcon: ({ color, size }) => (
              <Feather name="star" color={String(color)} size={size} />
            ),
          }}
        />
        <Tabs.Screen
          name="library"
          options={{
            title: "파츠 조합",
            tabBarIcon: ({ color, size }) => (
              <Feather name="layers" color={String(color)} size={size} />
            ),
          }}
        />
        <Tabs.Screen
          name="settings"
          options={{
            title: "설정",
            tabBarIcon: ({ color, size }) => (
              <Feather name="settings" color={String(color)} size={size} />
            ),
          }}
        />
      </Tabs>
    </RemixDraft.Provider>
  );
}
