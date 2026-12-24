import { Platform } from "react-native";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { Asset } from "expo-asset";
export const sample = require("../assets/images/iru.png");
export async function readArt(uri?: string, selected?: Blob) {
  if (!uri) {
    const img = await Asset.fromModule(sample).downloadAsync();
    uri = img.localUri || img.uri;
  }
  if (!selected && uri.startsWith("data:") && uri.includes(";base64,")) {
    return uri.slice(uri.indexOf(",") + 1);
  }
  if (Platform.OS !== "web") return new File(uri).base64();
  let blob = selected;
  if (!blob) {
    const response = await fetch(uri);
    if (!response.ok) throw new Error("Image unavailable");
    blob = await response.blob();
  }
  const source = blob;
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = reject;
    reader.readAsDataURL(source);
  });
}
export async function saveCard(zip: string, name: string) {
  const filename = name.replace(/[^a-zA-Z0-9가-힣_-]/g, "_") + ".zip";
  if (Platform.OS === "web") {
    const link = document.createElement("a");
    link.download = filename;
    link.href = URL.createObjectURL(
      new Blob([Uint8Array.from(atob(zip), (c) => c.charCodeAt(0))], {
        type: "application/zip",
      }),
    );
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    return;
  }
  const file = new File(Paths.cache, filename);
  file.create({ overwrite: true });
  file.write(zip, { encoding: "base64" });
  await Sharing.shareAsync(file.uri, {
    mimeType: "application/zip",
    UTI: "public.zip-archive",
  });
}

export async function shareMovie(mime: string, data: string) {
  if (
    !["video/webm", "video/mp4"].includes(mime) ||
    !data ||
    data.length > 33554432 ||
    !/^[a-z0-9+/]+={0,2}$/i.test(data)
  )
    throw Error("Invalid video");
  if (!(await Sharing.isAvailableAsync())) throw Error("Sharing unavailable");
  const file = new File(
    Paths.cache,
    `Iru-${Date.now()}.${mime === "video/mp4" ? "mp4" : "webm"}`,
  );
  try {
    file.create();
    file.write(data, { encoding: "base64" });
    await Sharing.shareAsync(file.uri, {
      mimeType: mime,
      dialogTitle: "영상 저장 또는 공유",
    });
  } finally {
    if (file.exists) file.delete();
  }
}
