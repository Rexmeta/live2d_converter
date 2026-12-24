import SwiftUI
import WidgetKit
import UIKit

struct Entry: TimelineEntry {
  let date = Date()
  var image: UIImage? = nil
  var link: URL? = nil
}

struct Provider: TimelineProvider {
  func placeholder(in context: Context) -> Entry { Entry() }
  func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) {
    completion(context.isPreview ? Entry() : read())
  }
  func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) {
    completion(Timeline(entries: [read()], policy: .after(Date().addingTimeInterval(1800))))
  }
  private func read() -> Entry {
    guard let bundle = Bundle.main.bundleIdentifier,
          let root = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: "group." + String(bundle.dropLast(".IruWidget".count))),
          let data = try? Data(contentsOf: root.appendingPathComponent("iru-preview.json")),
          let record = try? JSONDecoder().decode([String:String].self, from: data),
          let id = record["id"], UUID(uuidString: id) != nil,
          let encoded = record["png"], let png = Data(base64Encoded: encoded),
          let image = UIImage(data: png) else { return Entry() }
    return Entry(image: image, link: URL(string: "iru:///?avatar=\(id)"))
  }
}

@main
struct IruWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "IruWidget", provider: Provider()) { entry in
      Group {
        if let image = entry.image {
          Image(uiImage: image).resizable().scaledToFit().privacySensitive()
        } else {
          Text("이루 스튜디오에서\n아바타를 선택하세요").font(.caption).multilineTextAlignment(.center)
        }
      }
      .foregroundStyle(.white)
      .containerBackground(Color(red: 0.16, green: 0.15, blue: 0.24), for: .widget)
      .widgetURL(entry.link)
    }
    .configurationDisplayName("이루 아바타")
    .description("선택한 인물을 눌러 라이브 미니창을 여세요.")
    .supportedFamilies([.systemSmall, .systemMedium])
  }
}
