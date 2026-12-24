const { withXcodeProject } = require("expo/config-plugins");
const fs = require("node:fs");
const path = require("node:path");
const name = "IruWidget",
  key = "com.apple.security.application-groups";
function configure(config) {
  const id = config.ios?.bundleIdentifier;
  if (!id) return config;
  const group = "group." + id;
  const entitlements = (config.ios.entitlements ??= {});
  entitlements[key] = [...new Set([...(entitlements[key] || []), group])];
  const extra = (config.extra ??= {});
  const eas = (extra.eas ??= {});
  const build = (eas.build ??= {});
  const experimental = (build.experimental ??= {});
  const ios = (experimental.ios ??= {});
  ios.appExtensions = [
    ...(ios.appExtensions || []).filter((e) => e.targetName !== name),
    {
      targetName: name,
      bundleIdentifier: id + "." + name,
      entitlements: { [key]: [group] },
    },
  ];
  return config;
}
module.exports = function withIruWidget(config) {
  configure(config);
  return withXcodeProject(config, (mod) => {
    const id = mod.ios?.bundleIdentifier;
    if (!id) throw Error("이루 위젯 서명에 기존 iOS 번들 ID가 필요합니다.");
    const project = mod.modResults;
    const dir = path.join(mod.modRequest.platformProjectRoot, name);
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(
      path.join(__dirname, name + ".swift"),
      path.join(dir, name + ".swift"),
    );
    const plist = (inner) =>
      `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict>${inner}</dict></plist>`;
    fs.writeFileSync(
      path.join(dir, name + ".entitlements"),
      plist(`<key>${key}</key><array><string>group.${id}</string></array>`),
    );
    fs.writeFileSync(
      path.join(dir, name + "-Info.plist"),
      plist(`
 <key>CFBundleIdentifier</key><string>$(PRODUCT_BUNDLE_IDENTIFIER)</string>
 <key>CFBundleDisplayName</key><string>이루 아바타</string>
 <key>CFBundleName</key><string>$(PRODUCT_NAME)</string>
 <key>CFBundleExecutable</key><string>$(EXECUTABLE_NAME)</string>
 <key>CFBundlePackageType</key><string>XPC!</string>
 <key>CFBundleShortVersionString</key><string>$(MARKETING_VERSION)</string>
 <key>CFBundleVersion</key><string>$(CURRENT_PROJECT_VERSION)</string>
 <key>NSExtension</key><dict><key>NSExtensionPointIdentifier</key><string>com.apple.widgetkit-extension</string></dict>`),
    );
    if (!project.pbxTargetByName(name)) {
      // xcode only creates the host dependency if both sections exist.
      project.hash.project.objects.PBXTargetDependency ??= {};
      project.hash.project.objects.PBXContainerItemProxy ??= {};
      const target = project.addTarget(
        name,
        "app_extension",
        name,
        id + "." + name,
      );
      project.addBuildPhase(
        [name + "/" + name + ".swift"],
        "PBXSourcesBuildPhase",
        "Sources",
        target.uuid,
      );
      project.addBuildPhase(
        [],
        "PBXFrameworksBuildPhase",
        "Frameworks",
        target.uuid,
      );
    }
    for (const cfg of Object.values(project.pbxXCBuildConfigurationSection())) {
      const s = cfg.buildSettings;
      if (s?.PRODUCT_NAME?.replaceAll('"', "") === name)
        Object.assign(s, {
          APPLICATION_EXTENSION_API_ONLY: "YES",
          CODE_SIGN_ENTITLEMENTS: name + "/" + name + ".entitlements",
          IPHONEOS_DEPLOYMENT_TARGET: "17.0",
          SWIFT_VERSION: "5.0",
          TARGETED_DEVICE_FAMILY: "1",
          CURRENT_PROJECT_VERSION: mod.ios.buildNumber || "1",
          MARKETING_VERSION: mod.version || "1.0.0",
        });
    }
    return mod;
  });
};
// Signing metadata must also exist in static app.json before provisioning.
if (require.main === module) {
  const file = path.join(__dirname, "../app.json");
  const json = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!json.expo.ios.bundleIdentifier)
    throw Error("기존 iOS 번들 ID가 없습니다. 임의로 생성하지 않습니다.");
  configure(json.expo);
  fs.writeFileSync(file, JSON.stringify(json, null, 2) + "\n");
}
