import AppKit
import CoreServices
import UniformTypeIdentifiers

let bundle = "io.github.architawr.bb-finder-open"
guard let type = UTType(filenameExtension: "md"),
      type.identifier == "net.daringfireball.markdown" || type.preferredFilenameExtension == "md" else {
    fatalError("Markdown has no distinct document type. Select Open in BB in Finder Get Info.")
}
let mode = CommandLine.arguments.dropFirst().first
if mode == "--set" {
    let status = LSSetDefaultRoleHandlerForContentType(type.identifier as CFString, .all, bundle as CFString)
    guard status == noErr else { fatalError("Launch Services error: \\(status)") }
}
if let handler = LSCopyDefaultRoleHandlerForContentType(type.identifier as CFString, .all)?.takeRetainedValue() {
    print(handler)
} else {
    print("No default application")
}
