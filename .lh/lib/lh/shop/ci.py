"""S6: keep the published shop up to date without LandingHub running (docs/SHOP_DESIGN.md §7, S6).

When a shop with "Tự cập nhật web" is published to GitHub Pages, LandingHub also commits:
    .lh/lib/...                         this package (stdlib only) + static/shop assets
    .lh/run.py                          entry point
    .lh/<page id>.json                  how to render: path, base, site URL, pixels, Supabase URL + anon key
    .lh/<page id>.state.json            hash of the data last rendered + list of files the shop owns
    .github/workflows/lh-shop-<id>.yml  GitHub Actions: every N minutes → python3 .lh/run.py <id> → commit + push
A run reads the public data from Supabase, and only when it changed (hash) re-renders the shop files,
downloads new images, deletes files of removed products, and updates the state file.
"""
import argparse
import json
import sys
from pathlib import Path

from .. import util
from . import build, catalog, supa

LIB_FILES = ("__init__.py", "util.py", "shop/__init__.py", "shop/catalog.py", "shop/views.py", "shop/supa.py",
             "shop/sample.py", "shop/build.py", "shop/ci.py")
CRON = {15: "*/15 * * * *", 30: "*/30 * * * *", 60: "7 * * * *", 180: "7 */3 * * *"}

WORKFLOW = """# LandingHub — tự cập nhật web shop "{name}" từ Supabase. File do LandingHub tạo khi xuất bản, đừng sửa tay.
name: "Cập nhật shop {name}"
on:
  schedule:
    - cron: "{cron}"
  workflow_dispatch:
    inputs:
      force:
        description: "Build lại kể cả khi dữ liệu không đổi"
        type: boolean
        default: false
permissions:
  contents: write
concurrency:
  group: lh-shop-{pid}
  cancel-in-progress: false
jobs:
  build:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@v4
      - name: Build shop từ Supabase
        run: python3 .lh/run.py {pid} ${{{{ inputs.force && '--force' || '' }}}}
      - name: Đẩy lên GitHub Pages
        run: |
          if [ -n "$(git status --porcelain)" ]; then
            git config user.name "LandingHub bot"
            git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
            git add -A
            git commit -q -m "Cập nhật shop từ Supabase"
            git push
          else
            echo "Không có thay đổi"
          fi
"""

RUN_PY = '''"""LandingHub: build lại web shop từ Supabase trong GitHub Actions. Chạy: python3 .lh/run.py <mã trang> [--force]"""
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE / "lib"))
from lh.shop import ci  # noqa: E402

sys.exit(ci.main(HERE.parent, sys.argv[1:]))
'''


def _lh_root() -> Path:
    return Path(__file__).resolve().parent.parent


def bundle(pid: str, name: str, conf: dict, state: dict, every: int):
    """Files (repo-relative path, bytes) that make the repo able to rebuild itself."""
    yield ".lh/run.py", RUN_PY.encode("utf-8")
    for rel in LIB_FILES:
        yield ".lh/lib/lh/" + rel, (_lh_root() / rel).read_bytes()
    for asset in build.ASSETS:
        yield ".lh/lib/static/shop/" + asset, (build.STATIC_SHOP / asset).read_bytes()
    yield ".lh/%s.json" % pid, json.dumps(conf, ensure_ascii=False, indent=1).encode("utf-8")
    yield ".lh/%s.state.json" % pid, json.dumps(state, ensure_ascii=False, indent=1).encode("utf-8")
    safe_name = name.replace('"', "'").replace("\n", " ")
    yield ".github/workflows/lh-shop-%s.yml" % pid, WORKFLOW.format(
        name=safe_name, pid=pid, cron=CRON.get(every, CRON[30])).encode("utf-8")


def run(root: Path, pid: str, force=False, log=print) -> dict:
    """Rebuild the shop files inside the repo checkout `root`. → {"changed": bool, ...}"""
    root = Path(root)
    conf = json.loads((root / ".lh" / (pid + ".json")).read_text(encoding="utf-8"))
    state_file = root / ".lh" / (pid + ".state.json")
    state = json.loads(state_file.read_text(encoding="utf-8")) if state_file.is_file() else {}
    tables = supa.fetch_tables(conf["supabaseUrl"], conf["anonKey"])
    digest = build.content_hash(tables)
    if digest == state.get("hash") and not force:
        log("Dữ liệu không đổi kể từ lần build trước — bỏ qua.")
        return {"changed": False}
    cat = catalog.Catalog(tables)
    prefix = conf.get("path") or ""

    def rel_of(rel):
        return (prefix + "/" + rel) if prefix else rel

    # images already in the repo are kept (Storage paths are unique); new ones are downloaded straight into place
    images = supa.ImageCache(conf["supabaseUrl"], root / rel_of("img"), log)
    written = []
    for rel, data in build.render_files(cat, images.get, base=conf["base"], site_url=conf.get("siteUrl") or "",
                                        head_extra=conf.get("head") or "", body_extra=conf.get("body") or "",
                                        root=not prefix, client=conf.get("client")):
        full = rel_of(rel)
        f = util.safe_join(root, full)
        if not f.is_file() or f.read_bytes() != data:
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_bytes(data)
        written.append(full)
    removed = 0
    for old in sorted(set(state.get("files") or []) - set(written)):
        try:
            f = util.safe_join(root, old)
        except ValueError:
            continue
        if f.is_file():
            f.unlink()
            removed += 1
            d = f.parent
            while d != root and d.is_dir() and not any(d.iterdir()):
                d.rmdir()
                d = d.parent
    state_file.write_text(json.dumps({"hash": digest, "files": sorted(written), "at": util.now_iso()},
                                     ensure_ascii=False, indent=1), encoding="utf-8")
    for w in cat.warnings:
        log("Cảnh báo: " + w)
    log("Đã build %d file (%d sản phẩm), xoá %d file cũ." % (len(written), len(cat.products), removed))
    return {"changed": True, "files": len(written), "products": len(cat.products), "removed": removed}


def main(root, argv) -> int:
    ap = argparse.ArgumentParser(description="LandingHub shop rebuild")
    ap.add_argument("pid")
    ap.add_argument("--force", action="store_true")
    args = ap.parse_args(argv)
    try:
        run(Path(root), args.pid, force=args.force)
    except supa.SupabaseError as e:
        print("Lỗi Supabase: %s" % e, file=sys.stderr)
        return 1
    return 0
