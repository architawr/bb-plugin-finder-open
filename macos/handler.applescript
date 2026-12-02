on open documentsToOpen
  set helperPath to POSIX path of (path to resource "open-document")
  repeat with documentToOpen in documentsToOpen
    try
      do shell script "/bin/zsh " & quoted form of helperPath & " " & quoted form of (POSIX path of documentToOpen)
    on error reason
      display alert "Open in BB" message reason as critical
    end try
  end repeat
end open

on run
  display dialog "In Finder, select a Markdown file, choose Get Info, then choose Open in BB under Open with." buttons {"OK"} default button 1
end run
