// swift answer-reopen.swift <pid>
// After a program was stopped by force, macOS asks on its next start whether to reopen
// its windows, and the program waits. This presses "Don't Reopen" in that one process.
import ApplicationServices

func value(_ element: AXUIElement, _ name: String) -> AnyObject? {
  var result: AnyObject?
  return AXUIElementCopyAttributeValue(element, name as CFString, &result) == .success ? result : nil
}

func button(under element: AXUIElement, depth: Int) -> AXUIElement? {
  if value(element, kAXRoleAttribute) as? String == kAXButtonRole, let title = value(element, kAXTitleAttribute) as? String,
     title.hasPrefix("Don"), title.hasSuffix("Reopen") {
    return element
  }
  guard depth < 6, let children = value(element, kAXChildrenAttribute) as? [AXUIElement] else { return nil }
  for child in children {
    if let found = button(under: child, depth: depth + 1) { return found }
  }
  return nil
}

guard CommandLine.arguments.count == 2, let pid = pid_t(CommandLine.arguments[1]) else { fatalError("usage: answer-reopen <pid>") }
let application = AXUIElementCreateApplication(pid)
let windows = value(application, kAXWindowsAttribute) as? [AXUIElement] ?? []
for element in windows + [application] {
  if let found = button(under: element, depth: 0) {
    AXUIElementPerformAction(found, kAXPressAction as CFString)
    print("answered")
    break
  }
}
