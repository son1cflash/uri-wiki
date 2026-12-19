"""w/ 폴더의 문서들과 git 기록으로 index.json(문서 목록, 검색용 내용, 최근 변경)을 만든다."""
import json
import re
import os
import subprocess

DIR = "w"
EXT = ".txt"


def title_of(path):
    if not path.startswith(DIR + "/") or not path.endswith(EXT):
        return None
    return path[len(DIR) + 1 : -len(EXT)]


docs = {}
for root, _, files in os.walk(DIR):
    for f in files:
        p = os.path.join(root, f).replace(os.sep, "/")
        t = title_of(p)
        if t is None:
            continue
        with open(p, encoding="utf-8", errors="replace") as fh:
            docs[t] = {"t": t, "c": fh.read()}

log = subprocess.run(
    ["git", "-c", "core.quotepath=off", "log", "-n", "500", "--no-renames", "--name-status",
     "--format=@@%H%x09%an%x09%aI%x09%s", "--", DIR],
    capture_output=True, text=True, encoding="utf-8",
).stdout

recent = []
cur = None
for line in log.splitlines():
    if line.startswith("@@"):
        parts = line[2:].split("\t", 3)
        cur = {"a": parts[1], "d": parts[2], "msg": parts[3] if len(parts) > 3 else ""}
        # 위키 안 편집기로 저장한 경우 "[위키 편집: 닉네임] ..." 에서 닉네임을 편집자로 쓰기
        m = re.match(r"^\[위키 편집: (.{1,30}?)\] (.*)$", cur["msg"])
        if m:
            cur["a"], cur["msg"] = m.group(1), m.group(2)
        continue
    if not line.strip() or cur is None:
        continue
    status, _, path = line.partition("\t")
    t = title_of(path)
    if t is None:
        continue
    if len(recent) < 100:
        recent.append({"t": t, "s": status[:1], "a": cur["a"], "d": cur["d"], "msg": cur["msg"]})
    if t in docs and "m" not in docs[t]:
        docs[t]["m"] = cur["d"]
        docs[t]["a"] = cur["a"]

with open("index.json", "w", encoding="utf-8") as fh:
    json.dump({"docs": sorted(docs.values(), key=lambda d: d["t"]), "recent": recent, "built": os.environ.get("GITHUB_SHA", "")[:12] or str(int(__import__("time").time()))}, fh, ensure_ascii=False)
print(f"{len(docs)} docs, {len(recent)} recent changes")

# 배포할 때 index.html의 js/css 주소에 버전을 붙여서, 친구들 브라우저가 예전 코드를 쓰지 않게 하기
sha = os.environ.get("GITHUB_SHA", "")[:12]
if sha:
    with open("index.html", encoding="utf-8") as fh:
        html = fh.read()
    html = re.sub(r'(src|href)="((?:config|parser|app)\.js|style\.css)"', lambda m: f'{m.group(1)}="{m.group(2)}?v={sha}"', html)
    with open("index.html", "w", encoding="utf-8") as fh:
        fh.write(html)
    print("versioned assets:", sha)
