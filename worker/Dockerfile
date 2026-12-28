FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    NUMBA_CACHE_DIR=/tmp/numba-cache \
    OMP_NUM_THREADS=1 \
    OPENBLAS_NUM_THREADS=1

RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg libsndfile1 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY worker/constraints-embeddings.txt /app/worker/constraints-embeddings.txt
RUN python3 -m venv /app/.venv \
    && /app/.venv/bin/python -m pip install --no-cache-dir -c /app/worker/constraints-embeddings.txt --index-url https://download.pytorch.org/whl/cpu torch torchaudio torchvision

COPY analyzer /app/analyzer
COPY worker/requirements.txt /app/worker/requirements.txt
RUN /app/.venv/bin/python -m pip install --no-cache-dir -c /app/worker/constraints-embeddings.txt -r /app/worker/requirements.txt \
    && /app/.venv/bin/python -m pip check \
    && /app/.venv/bin/python -c "import numpy, torch, torchaudio, torchvision, laion_clap; print('Embedding imports OK')"

ENV PATH="/app/.venv/bin:${PATH}"
ENV HF_HOME=/app/model-cache XDG_CACHE_HOME=/tmp/cache
COPY worker /app/worker
RUN useradd --create-home --uid 10001 audio-worker \
    && mkdir -p /app/model-cache /app/jobs && chown audio-worker:audio-worker /app/model-cache /app/jobs
USER audio-worker

EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=600s --retries=3 \
    CMD ["python3", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=3)"]
CMD ["python3", "-m", "uvicorn", "worker.app:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1", "--timeout-graceful-shutdown", "590"]
