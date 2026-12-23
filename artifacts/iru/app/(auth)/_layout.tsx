import { Redirect, Stack } from "expo-router";
import { useAuth } from "@clerk/expo";

export default function AuthLayout() {
  const { isSignedIn } = useAuth();
  if (isSignedIn) return <Redirect href="/settings" />;
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: "#11111b" } }} />;
}
