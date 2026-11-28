# AQI Insight API image.
# Build from the REPO ROOT (the image needs analysis/, data/processed/ and models/ too):
#   docker build -f backend/Dockerfile -t aqi-insight-api .
#   docker run --rm -p 8000:8000 --env-file backend/.env aqi-insight-api
# Pinned to Python 3.11: the saved model was trained with it (models/aqi_next_day_v1.json).
FROM python:3.11-slim-bookworm

# No .pyc files, logs straight to stdout (Render shows stdout), smaller pip layers.
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

# libgomp1 = OpenMP runtime; scikit-learn and xgboost use it for multi-threading.
# The "slim" image does not include it.
RUN apt-get update \
 && apt-get install -y --no-install-recommends libgomp1 \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# 1) Dependencies first. Docker caches each step, so editing app code later
#    does not re-download pandas/sklearn (this layer only rebuilds when requirements change).
COPY backend/requirements.txt backend/requirements.txt
RUN pip install -r backend/requirements.txt

# 2) The analysis package (aqi.py, models.py, ...), installed normally (not editable).
COPY analysis/pyproject.toml analysis/pyproject.toml
COPY analysis/src analysis/src
RUN pip install ./analysis

# 3) Data and model the API serves. Paths match config.py (REPO_ROOT = /app).
COPY data/processed data/processed
COPY models models

# 4) The API code last: it changes most often.
COPY backend/app backend/app

# Don't run as root: if the app were ever compromised, the attacker gets a normal user.
RUN useradd --create-home --uid 10001 appuser
USER appuser
WORKDIR /app/backend

# Render injects PORT (default 10000); 8000 is for local `docker run`.
ENV PORT=8000
EXPOSE 8000

# One worker: the free plan has 512 MB RAM and each worker loads its own copy of data + model.
# `exec` makes uvicorn PID 1, so it receives Render's stop signal and shuts down cleanly.
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT} --workers 1"]
