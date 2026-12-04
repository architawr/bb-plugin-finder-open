# Finder Open for BB

Open an original Markdown file from macOS Finder in BB Desktop, including files outside any project's workspace. Finder can launch a closed BB. Documents use the BB host ID of the Mac that received the open event. Web clients ignore delivery requests.

## Install

Requires BB Desktop and CLI 0.51 with plugin SDK 0.6.216 or later, a connected local BB machine, and a logged-in desktop connected to the same server. The companion uses the installed bb CLI from ~/.local/bin, Homebrew, or /usr/local/bin.

1. Install the server plugin with `bb plugin install 'git:https://github.com/architawr/bb-plugin-finder-open.git@semver:^0.1.0' --yes`.
2. Clone this repository on the Mac and run `bash macos/install.sh`. The script builds and signs the AppleScript companion locally in ~/Applications.
3. Open a Markdown file using **Open With → Open in BB** to test. To make this the default, use **Finder → Get Info → Open with → Open in BB → Change All**. Alternatively run `swift macos/default.swift --set`; macOS may request confirmation.
4. To undo the association, select your previous editor in the same Finder menu.

## Delivery

The companion starts a short-lived loopback listener for the selected document and activates BB. On the first open, its configured BB CLI notifies the desktop. The desktop then connects to a local stream for later wakeups. A helper forwards only single-use tickets through this stream, using a private per-user Unix socket. Once the last desktop disconnects, the helper exits after 30 seconds. If the local channel is unavailable, delivery falls back to the BB CLI. The local desktop retrieves the selected path and host ID. Browser clients ignore these notifications. Only a configured BB origin or local BB origin with the ticket can read or acknowledge it. The listener closes on acknowledgement or timeout. No Finder document path is queued in the plugin database. If the current surface cannot open BB's usual file preview, the plugin opens its Finder Documents panel. BB reads the original from its host under the usual macOS access permissions.

## Development

Run `node --test macos/*.test.mjs`, `npm ci`, `npx tsc --noEmit`, and `bb plugin build .`. Test warm and cold launches from Finder on a logged-in Mac, including Unicode and spaces in filenames. Reinstall the local companion after changes under macos/.
