FROM python:3.12-alpine

WORKDIR /opt/paas

# NOTE: This Dockerfile is deliberately non-autonomous. 
# It provides only the Python environment and dependencies (pg8000, pyyaml, etc.).
# The actual control-plane application code and infrastructure scripts are
# injected at runtime via Kubernetes ConfigMaps (see deployment-control-plane.yaml).
ENV PYTHONUNBUFFERED=1
ENV PYTHONPATH=/opt/paas/control-plane/src

RUN apk add --no-cache \
      bash \
      ca-certificates \
      curl \
      kubectl \
    && addgroup -S -g 1001 paas \
    && adduser -S -u 1001 -G paas paas

RUN python3 -m pip install --no-cache-dir --upgrade pip \
    && python3 -m pip install --no-cache-dir \
      pyyaml \
      jsonschema \
      pg8000

COPY --chown=paas:paas src ./control-plane/src
COPY --chown=paas:paas scripts ./control-plane/scripts
COPY --chown=paas:paas README.md openapi.yaml ./control-plane/

RUN chmod +x /opt/paas/control-plane/scripts/*.py \
    && python3 - <<'PY_IMAGE_CHECK'
import jsonschema
import pg8000
import yaml

print("control-plane python deps OK")
PY_IMAGE_CHECK

USER paas

EXPOSE 8787

CMD ["python3", "/opt/paas/control-plane/scripts/serve.py", "--host", "0.0.0.0", "--port", "8787"]
