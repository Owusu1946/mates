// Reads a window's text through macOS accessibility, for asking a mate about your screen
// (src/main/summon/ScreenText.ts). Prints one JSON line, the same shape as the Windows reader:
// { text, selected, partial, items: [[role, name, value, x, y, width, height]] }, in screen points.
//
// Usage: ScreenText <pid> <x> <y> <width> <height> <budgetMs> <maxItems>
// The window is the app's window nearest that rectangle. Off-window controls are skipped, a secure
// text field's value is never read, and it stops at the budget, returning what it has.
// Built by scripts/mac-helper.mjs (swiftc), shipped in the app's Resources.

import ApplicationServices
import Foundation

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
// A hung app answers nothing rather than holding the look up.
AXUIElementSetMessagingTimeout(app, 0.25)
// Chromium and Electron apps build their web content's tree only when asked.
AXUIElementSetAttributeValue(app, "AXManualAccessibility" as CFString, kCFBooleanTrue)

let windows = (attribute(app, kAXWindowsAttribute) as? [AXUIElement]) ?? []
func distance(_ element: AXUIElement) -> Double {
  guard let rect = frame(element) else { return .infinity }
  return abs(rect.minX - target.minX) + abs(rect.minY - target.minY) + abs(rect.width - target.width) + abs(rect.height - target.height)
}
guard let window = windows.min(by: { distance($0) < distance($1) }) else {
  print("{\"text\":null,\"selected\":null,\"partial\":false,\"items\":[]}")
  exit(0)
}

var items: [[Any]] = []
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
      items.append([role, name, value, Int(rect.minX), Int(rect.minY), Int(rect.width), Int(rect.height)])
    }
  }
  if let children = attribute(element, kAXChildrenAttribute) as? [AXUIElement] {
    // Reversed onto the stack, so they're read in order.
    stack.append(contentsOf: children.reversed())
  }
}

// What you've selected: the app remembers its focused field even while Mates is in front.
var selected: String? = nil
if let focused = attribute(app, kAXFocusedUIElementAttribute), CFGetTypeID(focused) == AXUIElementGetTypeID() {
  let text = string(focused as! AXUIElement, kAXSelectedTextAttribute)
  if !text.isEmpty { selected = clip(text, 2000) }
}

let answer: [String: Any] = ["text": NSNull(), "selected": selected ?? NSNull(), "partial": partial, "items": items]
if let data = try? JSONSerialization.data(withJSONObject: answer), let line = String(data: data, encoding: .utf8) {
  print(line)
} else {
  print("{}")
}
