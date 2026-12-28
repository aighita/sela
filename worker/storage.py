from pathlib import Path

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

from .config import Settings


class WorkerError(Exception):
    def __init__(self, status_code: int, code: str, message: str):
        super().__init__(message)
        self.status_code, self.code = status_code, code


class R2Storage:
    def __init__(self, settings: Settings, client=None):
        self.settings = settings
        self.client = client if client is not None else boto3.client(
            "s3", endpoint_url=str(settings.r2_endpoint_url), region_name="auto",
            aws_access_key_id=settings.r2_access_key_id.get_secret_value(),
            aws_secret_access_key=settings.r2_secret_access_key.get_secret_value(),
            config=Config(signature_version="s3v4", s3={"addressing_style": "path"},
                          connect_timeout=settings.r2_connect_timeout_seconds,
                          read_timeout=settings.r2_read_timeout_seconds,
                          retries={"mode": "standard", "total_max_attempts": 3}))

    def close(self):
        self.client.close()

    def download(self, object_key: str, destination: Path) -> None:
        body = None
        try:
            response = self.client.get_object(Bucket=self.settings.r2_bucket, Key=object_key)
            body = response["Body"]
            limit = self.settings.max_file_bytes
            if response.get("ContentLength", 0) > limit:
                raise WorkerError(413, "FILE_TOO_LARGE", "R2 object exceeds the file-size limit")
            downloaded = 0
            with destination.open("wb") as handle:
                for chunk in body.iter_chunks(chunk_size=1024*1024):
                    downloaded += len(chunk)
                    if downloaded > limit:
                        raise WorkerError(413, "FILE_TOO_LARGE", "R2 object exceeds the file-size limit")
                    handle.write(chunk)
            if downloaded == 0:
                raise WorkerError(422, "EMPTY_AUDIO", "R2 object is empty")
            if "ContentLength" in response and downloaded != response["ContentLength"]:
                raise WorkerError(502, "R2_DOWNLOAD_FAILED", "R2 download was incomplete")
        except ClientError as exc:
            code = exc.response.get("Error", {}).get("Code")
            status = exc.response.get("ResponseMetadata", {}).get("HTTPStatusCode")
            if code in ("NoSuchKey", "NotFound", "404") or status == 404:
                raise WorkerError(404, "OBJECT_NOT_FOUND", "Audio object not found in R2") from exc
            raise WorkerError(502, "R2_DOWNLOAD_FAILED", "Unable to download the R2 object") from exc
        except BotoCoreError as exc:
            raise WorkerError(502, "R2_DOWNLOAD_FAILED", "Unable to download the R2 object") from exc
        finally:
            if body is not None:
                body.close()
