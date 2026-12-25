import { File, Paths } from "expo-file-system";
import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";
import type { Avatar, Layout } from "./state";
import { restore } from "./state";

const native =
  Platform.OS === "web"
    ? null
    : requireOptionalNativeModule<{
        publish(id: string, png: string): void;
        clear(): void;
        allowed(): boolean;
        unlocked?(): boolean;
        settings(): void;
        stop(): void;
      }>("IruAvatar");
type Overlay = {
  allowed(): boolean;
  unlocked?(): boolean;
  settings(): void;
  owner(): string | null;
  running(): boolean;
  start(
    owner: string,
    scene: {
      id: string;
      html: string;
      size: number;
      dock: boolean;
      server: string;
      key: string;
      preview: string;
    },
  ): void;
  stop(): void;
  clear(): void;
};
export const overlay =
  Platform.OS === "android" ? (native as unknown as Overlay | null) : null;
export const widget = Platform.OS === "ios" ? native : null;
export function storage(key: string) {
  if (Platform.OS === "web")
    return {
      read: () => localStorage.getItem(key),
      write: (s: string) => localStorage.setItem(key, s),
      remove: () => localStorage.removeItem(key),
    };
  const file = new File(Paths.document, key);
  return {
    read: () => (file.exists ? file.textSync() : null),
    write: (s: string) => file.write(s),
    remove: () => {
      if (file.exists) file.delete();
    },
  };
}
export function account(user: string) {
  const key = "iru-avatar-" + encodeURIComponent(user);
  const data = storage(key + ".json"),
    prefs = storage(key + ".layout");
  return {
    load() {
      const raw = data.read();
      const avatar: Avatar | null = raw ? JSON.parse(raw) : null;
      if (avatar && (!avatar.id || !avatar.model || !avatar.name))
        throw Error("Invalid avatar");
      return { avatar, layout: restore(prefs.read()) };
    },
    save: (avatar: Avatar) => data.write(JSON.stringify(avatar)),
    position: (layout: Layout) => prefs.write(JSON.stringify(layout)),
    remove: () => {
      data.remove();
      prefs.remove();
    },
  };
}
