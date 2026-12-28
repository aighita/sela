import io
import tempfile
import unittest
import wave
from pathlib import Path
from unittest.mock import Mock

from botocore.exceptions import ClientError
from botocore.response import StreamingBody
from fastapi.testclient import TestClient

from sela.media import AnalysisError
from worker.app import create_app
from worker.config import Settings
from worker.storage import R2Storage, WorkerError


def settings(**overrides):
    return Settings(r2_endpoint_url="https://example.r2.cloudflarestorage.com",
                    r2_bucket="samples", r2_access_key_id="test", r2_secret_access_key="test", **overrides)


def silence():
    data = io.BytesIO()
    with wave.open(data, "wb") as audio:
        audio.setnchannels(1)
        audio.setsampwidth(2)
        audio.setframerate(44100)
        audio.writeframes(bytes(44100*2))
    return data.getvalue()


class MemoryStorage:
    def __init__(self, error=None):
        self.paths = []
        self.keys = []
        self.error = error

    def download(self, key, destination):
        self.paths.append(destination)
        self.keys.append(key)
        destination.write_bytes(silence())
        if self.error:
            raise self.error


class HttpTests(unittest.TestCase):
    def test_health_and_real_analysis_cleanup(self):
        storage = MemoryStorage()
        with TestClient(create_app(settings(), storage)) as client:
            self.assertEqual(client.get("/health").json()["status"], "ok")
            response = client.post("/analyze", json={"objectKey": "originals/silence.wav", "assetId": "test_asset"})
            self.assertEqual(response.status_code, 200, response.text)
            result = response.json()
            self.assertEqual(result["analysis"]["assetId"], "test_asset")
            self.assertIsNone(result["analysis"]["rhythm"]["bpm"])
            self.assertEqual(len(result["waveform"]["peaks"]), 256)
            self.assertFalse(storage.paths[0].parent.exists())

    def test_auth_validation_and_busy_health(self):
        storage = MemoryStorage()
        with TestClient(create_app(settings(worker_api_key="secret"), storage)) as client:
            payload = {"objectKey": "audio.wav"}
            self.assertEqual(client.post("/analyze", json=payload).status_code, 401)
            headers = {"Authorization": "Bearer secret"}
            self.assertEqual(client.post("/analyze", json={"objectKey": "audio.txt"}, headers=headers).status_code, 422)
            self.assertEqual(client.post("/analyze", json={"objectKey": "audio.wav", "assetId": "../bad"}, headers=headers).status_code, 422)
            client.app.state.slots.acquire()
            try:
                response = client.post("/analyze", json=payload, headers=headers)
                self.assertEqual(response.status_code, 503)
                self.assertIn("Retry-After", response.headers)
                self.assertEqual(client.get("/health").status_code, 200)
            finally:
                client.app.state.slots.release()
            self.assertEqual(storage.paths, [])

    def test_extensionless_key_and_untrusted_path(self):
        storage = MemoryStorage()
        with TestClient(create_app(settings(), storage)) as client:
            response = client.post("/analyze", json={"objectKey": "../../object-without-extension", "filename": "sample.wav"})
            self.assertEqual(response.status_code, 200, response.text)
            self.assertEqual(storage.keys, ["../../object-without-extension"])
            self.assertEqual(storage.paths[0].name, "source.wav")

    def test_failures_cleanup_and_release_capacity(self):
        for error, expected in ((WorkerError(404, "OBJECT_NOT_FOUND", "Missing"), 404),
                                (WorkerError(502, "R2_DOWNLOAD_FAILED", "Network"), 502)):
            storage = MemoryStorage(error)
            with TestClient(create_app(settings(), storage)) as client:
                response = client.post("/analyze", json={"objectKey": "sample.wav"})
                self.assertEqual(response.status_code, expected)
                self.assertFalse(storage.paths[0].parent.exists())
                self.assertTrue(client.app.state.slots.acquire(blocking=False))
                client.app.state.slots.release()
        for error, expected in ((AnalysisError("invalid media"), 422), (RuntimeError("internal secret"), 500)):
            storage = MemoryStorage()
            with TestClient(create_app(settings(), storage, analyze=Mock(side_effect=error))) as client:
                response = client.post("/analyze", json={"objectKey": "sample.wav"})
                self.assertEqual(response.status_code, expected)
                self.assertNotIn("internal secret", response.text)
                self.assertFalse(storage.paths[0].parent.exists())


class StorageTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.destination = Path(self.temp.name)/"source.wav"

    def test_stream_download_and_body_closed(self):
        body = StreamingBody(io.BytesIO(b"audio"), 5)
        client = Mock()
        client.get_object.return_value = {"Body": body, "ContentLength": 5}
        R2Storage(settings(), client).download("a.wav", self.destination)
        self.assertEqual(self.destination.read_bytes(), b"audio")
        self.assertTrue(body._raw_stream.closed)
        client.get_object.assert_called_once_with(Bucket="samples", Key="a.wav")

    def test_limits_checked_in_headers_and_stream(self):
        for reported_size in (1, 5):
            body = StreamingBody(io.BytesIO(b"audio"), 5)
            client = Mock()
            client.get_object.return_value = {"Body": body, "ContentLength": reported_size}
            with self.assertRaises(WorkerError) as error:
                R2Storage(settings(max_file_bytes=3), client).download("a.wav", self.destination)
            self.assertEqual(error.exception.status_code, 413)
            self.assertTrue(body._raw_stream.closed)

    def test_not_found_and_network_errors(self):
        for code, expected in (("NoSuchKey", 404), ("AccessDenied", 502)):
            client = Mock()
            client.get_object.side_effect = ClientError({"Error": {"Code": code}}, "GetObject")
            with self.assertRaises(WorkerError) as error:
                R2Storage(settings(), client).download("missing.wav", self.destination)
            self.assertEqual(error.exception.status_code, expected)

    def test_empty_and_truncated_downloads(self):
        for data, declared_size, expected in ((b"", 0, 422), (b"audio", 10, 502)):
            body = StreamingBody(io.BytesIO(data), declared_size)
            client = Mock()
            client.get_object.return_value = {"Body": body, "ContentLength": declared_size}
            with self.assertRaises(WorkerError) as error:
                R2Storage(settings(), client).download("a.wav", self.destination)
            self.assertEqual(error.exception.status_code, expected)
            self.assertTrue(body._raw_stream.closed)


if __name__ == "__main__":
    unittest.main()
