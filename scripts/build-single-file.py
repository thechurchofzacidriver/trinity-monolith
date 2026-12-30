#!/usr/bin/env python3
"""Bundle modular /docs files into one standalone HTML file."""
import pathlib, re
root = pathlib.Path(__file__).resolve().parent.parent
web = root / "docs"
html = (web / "index.html").read_text(encoding="utf-8")
html = re.sub(r'<link rel="stylesheet" href="([^"]+)"\s*/?>', lambda m: "<style>\n" + (web / m.group(1)).read_text(encoding="utf-8") + "\n</style>", html)
html = re.sub(r'<script src="([^"]+)"></script>', lambda m: "<script>\n" + (web / m.group(1)).read_text(encoding="utf-8") + "\n</script>", html)
out = root / "dist-single-file.html"
out.write_text(html, encoding="utf-8")
print(f"Built {out} ({len(html)} bytes)")
