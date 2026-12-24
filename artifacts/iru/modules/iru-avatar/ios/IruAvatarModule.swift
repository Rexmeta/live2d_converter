import ExpoModulesCore
import Foundation
import WidgetKit

private func destination() throws -> URL {
  guard let id = Bundle.main.bundleIdentifier,
        let root = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: "group." + id)
  else { throw CocoaError(.fileWriteNoPermission) }
  return root.appendingPathComponent("iru-preview.json")
}

public final class IruAvatarModule: Module {
  public func definition() -> ModuleDefinition {
    Name("IruAvatar")
    Function("publish") { (id: String, png: String) throws -> Void in
      let url = try destination()
      let data = try JSONEncoder().encode(["id": id, "png": png])
      try data.write(to: url, options: [.atomic, .completeFileProtection])
      WidgetCenter.shared.reloadTimelines(ofKind: "IruWidget")
    }
    Function("clear") { () throws -> Void in
      let url = try destination()
      if FileManager.default.fileExists(atPath: url.path) {
        try FileManager.default.removeItem(at: url)
      }
      WidgetCenter.shared.reloadTimelines(ofKind: "IruWidget")
    }
  }
}
