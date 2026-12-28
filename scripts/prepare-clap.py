"""Download the official CLAP HTSAT-tiny non-fusion checkpoint, never overwrite it."""
import argparse
import hashlib
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.request import urlopen

URL = "https://huggingface.co/lukewys/laion_clap/resolve/main/630k-audioset-best.pt"
DEFAULT = Path(__file__).resolve().parents[1] / "worker/models/clap.pt"
# SHA-256 published on the official checkpoint's Hugging Face file page.
DEFAULT_SHA256 = "8053c9775516af2f4902e1e8281e356cc1bf7a85e8b761908170767b77c3f037"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=DEFAULT)
    parser.add_argument("--sha256", default=DEFAULT_SHA256, help="Expected checkpoint checksum (defaults to the official published SHA-256)")
    args = parser.parse_args()
    target = args.output.resolve()
    if target.exists():
        with target.open("rb") as source:
            digest = hashlib.file_digest(source, "sha256").hexdigest()
    else:
        target.parent.mkdir(parents=True, exist_ok=True)
        temporary = None
        try:
            with NamedTemporaryFile(dir=target.parent, prefix=".clap-", suffix=".part", delete=False) as output:
                temporary = Path(output.name)
                hasher = hashlib.sha256()
                size = 0
                print(f"Downloading official HTSAT-tiny checkpoint to {target}", flush=True)
                with urlopen(URL, timeout=60) as response:
                    while chunk := response.read(1024 * 1024):
                        size += len(chunk)
                        if size > 2_000_000_000:
                            raise ValueError("Checkpoint exceeds the 2 GB download limit")
                        output.write(chunk)
                        hasher.update(chunk)
                if size < 1_000_000:
                    raise ValueError("Response is too small to be a CLAP checkpoint")
                digest = hasher.hexdigest()
            if args.sha256 and digest != args.sha256.lower():
                raise ValueError("Checkpoint SHA-256 mismatch")
            # Exclusive creation prevents concurrent runs replacing an existing model.
            target.hardlink_to(temporary)
        finally:
            if temporary is not None:
                temporary.unlink(missing_ok=True)
    if args.sha256 and digest != args.sha256.lower():
        raise ValueError("Existing checkpoint SHA-256 mismatch; file was not changed")
    print(f"Checkpoint: {target}\nSHA-256: {digest}")
    print("Checkpoint identity is stored with every embedding. Review checkpoint terms before production use.")


if __name__ == "__main__":
    main()
