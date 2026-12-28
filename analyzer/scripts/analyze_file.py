"""Compatibility entry point: python analyzer/scripts/analyze_file.py song.mp3."""
import sys
from sela.__main__ import main

if __name__ == "__main__":
    sys.exit(main(["analyze", *sys.argv[1:]]))
