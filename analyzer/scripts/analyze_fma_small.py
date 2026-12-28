"""Analyze the first 50 FMA Small MP3s in sorted relative-path order."""
import argparse
import json
import sys
from pathlib import Path

REPOSITORY_ROOT = Path(__file__).resolve().parents[2]


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, default=REPOSITORY_ROOT / "data/fma_small")
    parser.add_argument("--output", type=Path, default=REPOSITORY_ROOT / "data/fma_small_analyzed")
    parser.add_argument("--limit", type=int, default=50)
    parser.add_argument("--dry-run", action="store_true", help="List selected files without analyzing")
    parser.add_argument("--embedding-provider", choices=("none", "clap"), default="none")
    parser.add_argument("--clap-checkpoint", type=Path)
    args = parser.parse_args(argv)
    if args.limit < 1:
        parser.error("--limit must be positive")
    source_root = args.input.resolve()
    output_root = args.output.resolve()
    if not source_root.is_dir():
        parser.error(f"Input directory does not exist: {source_root}")
    if output_root == source_root or source_root in output_root.parents:
        parser.error("Output directory must be outside the source directory")
    files = sorted(
        (path for path in source_root.rglob("*") if path.is_file() and path.suffix.lower() == ".mp3"),
        key=lambda path: path.relative_to(source_root).as_posix(),
    )[:args.limit]
    if not files:
        parser.error(f"No MP3 files found under {source_root}")
    if args.dry_run:
        for path in files:
            print(path.relative_to(source_root).as_posix())
        return 0

    try:
        from sela.pipeline import analyze_file, write_json
    except ImportError as exc:
        print(f"Analyzer dependencies unavailable: {exc}\n"
              "Install them in the virtual environment with:\n"
              f"  analyzer/.venv/bin/python -m pip install -e {REPOSITORY_ROOT / 'analyzer'}",
              file=sys.stderr)
        return 1

    records = []
    provider = None
    if args.embedding_provider == "clap":
        if not args.clap_checkpoint:
            parser.error("--embedding-provider clap requires --clap-checkpoint")
        from sela.config import AnalyzerConfig
        from sela.embeddings import ClapProvider
        provider = ClapProvider(args.clap_checkpoint, AnalyzerConfig())
        provider.load()
        provider.warmup()
    for index, path in enumerate(files, start=1):
        relative_source = path.relative_to(source_root)
        relative_output = relative_source.with_suffix(".json")
        print(f"[{index}/{len(files)}] {relative_source.as_posix()}", flush=True)
        record = {"source": relative_source.as_posix(), "output": relative_output.as_posix()}
        try:
            result = analyze_file(path, output=output_root / relative_output, artifact_root=output_root,
                                  embedding_provider=provider)
            if provider is not None and result.embedding is None:
                raise RuntimeError("Embedding failed; this track is not ready for similarity search")
            record.update(status="ready", assetId=result.asset_id, warnings=result.quality.warnings)
        except Exception as exc:
            # A corrupt recording must not prevent the remaining selected files running.
            record.update(status="failed", error=str(exc))
            print(f"  Failed: {exc}", file=sys.stderr, flush=True)
        records.append(record)
        succeeded = sum(item["status"] == "ready" for item in records)
        write_json(output_root / "summary.json", {
            "inputDirectory": str(source_root),
            "selected": len(files),
            "processed": len(records),
            "succeeded": succeeded,
            "failed": len(records) - succeeded,
            "files": records,
        })

    failed = sum(record["status"] == "failed" for record in records)
    print(f"Completed: {len(records) - failed} succeeded, {failed} failed. Output: {output_root}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
