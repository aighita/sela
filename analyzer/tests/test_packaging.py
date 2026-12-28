"""Smoke tests for an installed SELA distribution (no DSP dependencies needed)."""
import importlib.metadata
import subprocess
import sys
import tempfile
import unittest

import sela


class PackagingTests(unittest.TestCase):
    def test_release_version(self):
        self.assertEqual(sela.__version__, "0.1.0")
        self.assertEqual(importlib.metadata.version("sela"), sela.__version__)
        self.assertEqual(sela.ANALYSIS_VERSION, "analysis-v1.0.0")

    def test_console_entry_point(self):
        distribution = importlib.metadata.distribution("sela")
        entry_points = {entry.name: entry.value for entry in distribution.entry_points
                        if entry.group == "console_scripts"}
        self.assertEqual(entry_points["sela"], "sela.__main__:main")

    def test_module_cli_outside_repository(self):
        with tempfile.TemporaryDirectory() as directory:
            for args, expected in ((["--version"], "sela 0.1.0"), (["--help"], "analyze")):
                result = subprocess.run([sys.executable, "-m", "sela", *args],
                                        cwd=directory, capture_output=True, text=True,
                                        timeout=10, check=True)
                self.assertIn(expected, result.stdout)


if __name__ == "__main__":
    unittest.main()
