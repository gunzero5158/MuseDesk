FROM python:3.11-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app.py .
COPY static ./static
ENV HOST=0.0.0.0 PORT=7860 DATA_DIR=/data
VOLUME ["/data"]
EXPOSE 7860
CMD ["python", "app.py"]
