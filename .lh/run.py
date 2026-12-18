"""LandingHub: build lại web shop từ Supabase trong GitHub Actions. Chạy: python3 .lh/run.py <mã trang> [--force]"""
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE / "lib"))
from lh.shop import ci  # noqa: E402

sys.exit(ci.main(HERE.parent, sys.argv[1:]))
