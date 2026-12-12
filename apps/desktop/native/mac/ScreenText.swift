// Usage: ScreenText <pid> <x> <y> <width> <height> <budgetMs> <maxItems>

import ApplicationServices
import Foundation

struct ScreenItem: Encodable {
  let role: String
  let name: String
  let value: String
  // Accessibility frames are already in screen points.
  let x: Int
  let y: Int
  let width: Int
  let height: Int

  func encode(to encoder: Encoder) throws {
    // parseRead consumes this positional wire format on both macOS and Windows.
    var row = encoder.unkeyedContainer()
    try row.encode(role)
    try row.encode(name)
    try row.encode(value)
    try row.encode(x)
    try row.encode(y)
    try row.encode(width)
    try row.encode(height)
  }
}

struct ScreenRead: Encodable {
  let text: String? = nil
  let selected: String?
  let partial: Bool
  let items: [ScreenItem]

  enum CodingKeys: String, CodingKey {
    case text, selected, partial, items
  }

  func encode(to encoder: Encoder) throws {
    var answer = encoder.container(keyedBy: CodingKeys.self)
    // Keep absent text fields as explicit nulls in the existing response shape.
    try answer.encode(text, forKey: .text)
    try answer.encode(selected, forKey: .selected)
    try answer.encode(partial, forKey: .partial)
    try answer.encode(items, forKey: .items)
  }
}

func printRead(_ read: ScreenRead) {
  if let data = try? JSONEncoder().encode(read), let line = String(data: data, encoding: .utf8) {
    print(line)
  } else {
    print("{}")
  }
}

let arguments = CommandLine.arguments
guard arguments.count >= 8, let pid = Int32(arguments[1]),
  let x = Double(arguments[2]), let y = Double(arguments[3]), let width = Double(arguments[4]), let height = Double(arguments[5]),
  let budgetMs = Double(arguments[6]), let cap = Int(arguments[7])
else {
  print("{}")
  exit(0)
}
let target = CGRect(x: x, y: y, width: width, height: height)
let deadline = Date().addingTimeInterval(budgetMs / 1000)
let skipRoles: Set<String> = ["group", "scrollarea", "splitgroup", "layoutarea", "unknown", "toolbar", "scrollbar", "splitter", "window", "valueindicator"]

func attribute(_ element: AXUIElement, _ name: String) -> AnyObject? {
  var value: AnyObject?
  return AXUIElementCopyAttributeValue(element, name as CFString, &value) == .success ? value : nil
}

func string(_ element: AXUIElement, _ name: String) -> String {
  guard let value = attribute(element, name) else { return "" }
  if let text = value as? String { return text }
  if let number = value as? NSNumber { return number.stringValue }
  if let url = value as? URL { return url.absoluteString }
  return ""
}

func frame(_ element: AXUIElement) -> CGRect? {
  guard let position = attribute(element, kAXPositionAttribute), let size = attribute(element, kAXSizeAttribute),
    CFGetTypeID(position) == AXValueGetTypeID(), CFGetTypeID(size) == AXValueGetTypeID()
  else { return nil }
  var point = CGPoint.zero
  var extent = CGSize.zero
  AXValueGetValue(position as! AXValue, .cgPoint, &point)
  AXValueGetValue(size as! AXValue, .cgSize, &extent)
  return CGRect(origin: point, size: extent)
}

func clip(_ text: String, _ limit: Int) -> String {
  let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
  return trimmed.count > limit ? String(trimmed.prefix(limit)) : trimmed
}

let app = AXUIElementCreateApplication(pid)
AXUIElementSetMessagingTimeout(app, 0.25)
// Chromium and Electron apps build their web content's tree only when asked.
AXUIElementSetAttributeValue(app, "AXManualAccessibility" as CFString, kCFBooleanTrue)

let windows = (attribute(app, kAXWindowsAttribute) as? [AXUIElement]) ?? []
func distance(_ element: AXUIElement) -> Double {
  guard let rect = frame(element) else { return .infinity }
  return abs(rect.minX - target.minX) + abs(rect.minY - target.minY) + abs(rect.width - target.width) + abs(rect.height - target.height)
}
guard let window = windows.min(by: { distance($0) < distance($1) }) else {
  printRead(ScreenRead(selected: nil, partial: false, items: []))
  exit(0)
}

var items: [ScreenItem] = []
var partial = false
var stack: [AXUIElement] = [window]
while let element = stack.popLast() {
  if Date() > deadline || items.count >= cap {
    partial = true
    break
  }
  let role = string(element, kAXRoleAttribute).replacingOccurrences(of: "AX", with: "").lowercased()
  let subrole = string(element, kAXSubroleAttribute)
  let rect = frame(element)
  if let rect = rect, !rect.intersects(target) { continue }
  if !skipRoles.contains(role), let rect = rect, rect.width >= 1, rect.height >= 1 {
    let name = clip(string(element, kAXTitleAttribute).isEmpty ? string(element, kAXDescriptionAttribute) : string(element, kAXTitleAttribute), 150)
    let secure = role == "securetextfield" || subrole == "AXSecureTextField"
    let value = secure ? "" : clip(role == "webarea" ? string(element, "AXURL") : string(element, kAXValueAttribute), 300)
    if !name.isEmpty || !value.isEmpty {
      items.append(ScreenItem(role: role, name: name, value: value, x: Int(rect.minX), y: Int(rect.minY), width: Int(rect.width), height: Int(rect.height)))
    }
  }
  if let children = attribute(element, kAXChildrenAttribute) as? [AXUIElement] {
    stack.append(contentsOf: children.reversed())
  }
}

var selected: String? = nil
if let focused = attribute(app, kAXFocusedUIElementAttribute), CFGetTypeID(focused) == AXUIElementGetTypeID() {
  let text = string(focused as! AXUIElement, kAXSelectedTextAttribute)
  if !text.isEmpty { selected = clip(text, 2000) }
}

printRead(ScreenRead(selected: selected, partial: partial, items: items))
