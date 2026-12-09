"""docs/ の文書から、A4で印刷できるHTML（print/）を作る。

使い方:  python tools/build_print.py
必要:    pip install markdown
文書（docs/*.md）を直したら、これを実行して print/ を作り直す。
"""
import pathlib
import re

import markdown

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "print"

# (元の文書, 出力名, 画面での名前, 印刷しない部分が始まる見出し)
DOCS = [
    ("consent.md", "consent.html", "説明書と同意書", "必須項目チェック表"),
    ("pamphlet.md", "pamphlet.html", "患者・家族向けパンフレット", None),
    ("supplies.md", "supplies.html", "物品リスト", None),
    ("nursing-instructions.md", "nursing-instructions.html", "訪問看護への指示（別紙）", None),
]

CSS = """
@page { size: A4; margin: 15mm 14mm; }
body { font-family: "Hiragino Sans","Noto Sans JP","Yu Gothic",Meiryo,sans-serif;
       font-size: 11pt; line-height: 1.6; color: #000; max-width: 182mm; margin: 0 auto; padding: 8mm 0; }
h1 { font-size: 16pt; border-bottom: 2px solid #000; padding-bottom: 2mm; margin: 0 0 4mm; }
h2 { font-size: 13pt; border-left: 5px solid #000; padding-left: 2mm; margin: 6mm 0 2mm; break-after: avoid; }
h3 { font-size: 11.5pt; margin: 4mm 0 1mm; break-after: avoid; }
table { border-collapse: collapse; width: 100%; margin: 2mm 0; break-inside: auto; }
tr { break-inside: avoid; }
th, td { border: 1px solid #444; padding: 1.5mm 2mm; vertical-align: top; }
th { background: #eee; }
hr { border: 0; border-top: 1px dashed #888; margin: 5mm 0; }
a { color: inherit; text-decoration: none; }
.toolbar { position: sticky; top: 0; background: #fff; padding: 6px 0; margin-bottom: 6px; }
.toolbar button { font-size: 14px; padding: 6px 14px; }
@media print { .toolbar { display: none; } body { padding: 0; } }
"""


def strip_notes(md: str, cut_heading):
    lines = md.splitlines()
    # 文書冒頭の注意書き（> で始まる行）は印刷しない
    out, head_done = [], False
    for ln in lines:
        if not head_done and ln.startswith(">"):
            continue
        if ln.strip() and not ln.startswith("#") and not ln.startswith(">"):
            head_done = True
        out.append(ln)
    text = "\n".join(out)
    if cut_heading:
        m = re.search(r"^#+ .*" + re.escape(cut_heading) + r".*$", text, flags=re.M)
        if m:
            text = text[: m.start()]
    # 文書間のリンク（.md）は印刷物では文字だけにする
    text = re.sub(r"\[([^\]]+)\]\([^)]+\.md[^)]*\)", r"\1", text)
    return text


def page(title, body):
    return f"""<!DOCTYPE html>
<html lang="ja"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title><style>{CSS}</style></head>
<body><div class="toolbar"><button onclick="window.print()">印刷する</button></div>
{body}
</body></html>
"""


def main():
    OUT.mkdir(exist_ok=True)
    links = []
    for src, dst, label, cut in DOCS:
        md = (ROOT / "docs" / src).read_text(encoding="utf-8")
        html = markdown.markdown(strip_notes(md, cut), extensions=["tables"])
        (OUT / dst).write_text(page(label, html), encoding="utf-8")
        links.append(f'<li><a href="{dst}">{label}</a></li>')
    index = "<h1>印刷用の書類（仮）</h1><p>開いて「印刷する」を押してください。A4用です。</p><ul>" + "".join(links) + "</ul>"
    (OUT / "index.html").write_text(page("印刷用の書類", index), encoding="utf-8")
    print("作成:", ", ".join(d[1] for d in DOCS))


if __name__ == "__main__":
    main()
