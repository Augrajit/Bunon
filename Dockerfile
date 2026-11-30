# Bunon API for Hugging Face Spaces (Docker, free CPU) or Render (FRONTEND_PLAN.md §6, SPEC.md D39).
# Copies an allow-list only: never data/raw, data/private, data/Documents, .env or the front end's node_modules.
#   docker build -t bunon-api . && docker run -p 7860:7860 bunon-api      # then http://localhost:7860/docs
FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 \
    BUNON_LLM_MODE=offline \
    BUNON_STORE_DIR=/home/user/runtime/sessions \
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
RUN mkdir -p data/runtime /home/user/runtime/sessions && chown -R user data/runtime /home/user/runtime

USER user
EXPOSE 7860
# BUNON_API_ORIGINS (the front end's address) and, for live AI, GEMINI_API_KEY + BUNON_LLM_MODE=live are Space secrets.
CMD ["python", "-m", "uvicorn", "api.main:app", "--host", "0.0.0.0", "--port", "7860"]
