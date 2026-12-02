---
name: finder-open
description: Diagnose Markdown opens from Finder through Open in BB on a Mac.
---

The companion creates one UUID per document and calls `bb finder-open submit <uuid> <host-id> <absolute-md-path>` until it receives `opened`. Reuse the UUID on retries. The confirmation means the desktop accepted the preview. The host id belongs to the Mac holding the document. Both the Mac CLI and the desktop must connect to the same BB server.
