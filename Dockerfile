# Bunon as ONE service on Render (free web service): the API under /api and the built front end at /, plus an engine
# snapshot of the demo path computed at build time so 0.1 CPU does not recompute it (SPEC.md D40, DEPLOY.md).
# Copies an allow-list only: never data/raw, data/private, the documents folder, .env or node_modules.

# 1. the front end (static build; the logo slot frontend/src/brand/logo.svg is picked up here if present)
FROM node:22-slim AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# 2. the API, the engine snapshot and the built front end
FROM python:3.11-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 \
    BUNON_LLM_MODE=offline \
    BUNON_STORE_DIR=/home/user/runtime/sessions \
    BUNON_ENGINE_SNAPSHOT=/home/user/app/data/engine_snapshot.pkl \
    BUNON_FRONTEND_DIST=/home/user/app/frontend/dist \
    OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1
RUN useradd -m -u 1000 user
WORKDIR /home/user/app
COPY requirements.txt requirements-api.txt ./
RUN pip install --no-cache-dir -r requirements-api.txt
COPY --chown=user bunon/ bunon/
COPY --chown=user api/ api/
COPY --chown=user data/processed/ data/processed/
COPY --chown=user data/llm_cache/ data/llm_cache/
COPY --chown=user data/demo/ data/demo/
COPY --chown=user data/calibration.json data/calibration.json
COPY --chown=user --from=web /web/dist frontend/dist
RUN mkdir -p data/runtime /home/user/runtime/sessions && chown -R user data /home/user/runtime
USER user
RUN python -m api.snapshot "$BUNON_ENGINE_SNAPSHOT"
# Render sets PORT (10000 by default). GEMINI_API_KEY and BUNON_LLM_MODE come from the service's environment.
CMD ["sh", "-c", "python -m uvicorn api.serve:app --host 0.0.0.0 --port ${PORT:-10000}"]
