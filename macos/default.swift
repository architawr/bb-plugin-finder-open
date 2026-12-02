import AppKit
import UniformTypeIdentifiers

let workspace = NSWorkspace.shared
let app = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Applications/Open in BB.app")
guard let type = UTType(filenameExtension: "md"), type.preferredFilenameExtension == "md" else {
    fatalError("Markdown has no distinct document type.")
}
func report(_ error: Error? = nil) {
    let selected = workspace.urlForApplication(toOpen: type)
    print(selected?.path ?? "No application registered")
    if let error { FileHandle.standardError.write(Data((error.localizedDescription + "\n").utf8)); exit(1) }
    if CommandLine.arguments.contains("--set") && selected?.standardizedFileURL != app.standardizedFileURL {
        FileHandle.standardError.write(Data("Finder has not confirmed the new default. Use Get Info → Open with → Change All.\n".utf8))
        exit(1)
    }
}
if CommandLine.arguments.contains("--set") {
    workspace.setDefaultApplication(at: app, toOpen: type) { error in report(error); exit(0) }
    RunLoop.main.run()
} else { report() }
