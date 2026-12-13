FROM python:3.13-slim
WORKDIR /app
COPY backend/requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt
COPY backend/app /app/backend/app
COPY backend/__init__.py /app/backend/__init__.py
COPY frontend/dist /app/frontend/dist
COPY run.py /app/run.py
ENV PYTHONUNBUFFERED=1 HOST_IP=0.0.0.0 PORT=8000 OPEN_BROWSER=0 DATA_DIR=/data
VOLUME ["/data"]
EXPOSE 8000
CMD ["python", "run.py"]
