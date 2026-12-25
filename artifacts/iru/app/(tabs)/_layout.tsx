import { Floating } from "@/components/floating/Floating";
import { useAuth } from "@clerk/expo";
import { Tabs } from "expo-router";
import { Feather } from "@expo/vector-icons";
import colors from "@/constants/colors";
const c = colors.light;

export default function Layout() {
  const { userId, isLoaded } = useAuth();
  return (
    <Floating key={userId || "visitor"} user={userId} ready={isLoaded}>
      <StudioTabs />
    </Floating>
  );
}
function StudioTabs() {
  return (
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
        name="settings"
        options={{
          title: "설정",
          tabBarIcon: ({ color, size }) => (
            <Feather name="settings" color={String(color)} size={size} />
          ),
        }}
      />
    </Tabs>
  );
}
