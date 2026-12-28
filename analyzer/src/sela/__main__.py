import argparse
import json
import logging
import sys
from pathlib import Path

from . import __version__


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(prog="sela", description="SameEnergyLoops local audio analyzer")
    parser.add_argument("--version", action="version", version=f"%(prog)s {__version__}")
    commands = parser.add_subparsers(dest="command", required=True)
    analyze = commands.add_parser("analyze", help="Analyze one audio file")
    analyze.add_argument("audio", type=Path)
    analyze.add_argument("--output", type=Path, default=Path("analyzer/output/analysis.json"))
    analyze.add_argument("--asset-id")
    analyze.add_argument("--artifact-root", type=Path)
    analyze.add_argument("--config", type=Path, help="JSON AnalyzerConfig overrides")
    analyze.add_argument("--embedding-provider", choices=("none", "clap"), default="none")
    analyze.add_argument("--clap-checkpoint", type=Path)
    analyze.add_argument("--fingerprint", action="store_true", help="Run optional fpcalc")
    analyze.add_argument("--verbose", action="store_true")
    schema = commands.add_parser("schema", help="Emit the canonical JSON Schema")
    schema.add_argument("--output", type=Path)
    args = parser.parse_args(argv)
    from pydantic import ValidationError

    from .config import AnalyzerConfig
    from .embeddings import ClapProvider
    from .media import AnalysisError
    from .models import AnalysisResult
    from .pipeline import analyze_file, write_json

    if args.command == "schema":
        payload = AnalysisResult.model_json_schema(by_alias=True)
        if args.output:
            write_json(args.output, payload)
        else:
            print(json.dumps(payload, indent=2))
        return 0
    logging.basicConfig(level=logging.INFO if args.verbose else logging.WARNING, stream=sys.stderr)
    try:
        config = AnalyzerConfig.model_validate_json(args.config.read_text()) if args.config else AnalyzerConfig()
        provider = None
        if args.embedding_provider == "clap":
            if args.clap_checkpoint is None:
                parser.error("--embedding-provider clap requires --clap-checkpoint")
            provider = ClapProvider(args.clap_checkpoint, config)
        result = analyze_file(args.audio, output=args.output, artifact_root=args.artifact_root,
                              asset_id=args.asset_id, config=config,
                              embedding_provider=provider, fingerprint=args.fingerprint)
    except (AnalysisError, ValidationError, OSError, ValueError) as exc:
        print(json.dumps({"status": "failed", "error": str(exc)}), file=sys.stderr)
        return 1
    print(json.dumps({"status": "ready", "assetId": result.asset_id, "output": str(args.output),
                      "warnings": result.quality.warnings}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
