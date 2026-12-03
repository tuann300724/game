# Image chạy cả API lẫn frontend tĩnh bằng một tiến trình uvicorn.
FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app
COPY backend/requirements.txt backend/requirements.txt
RUN pip install -r backend/requirements.txt

COPY backend backend
COPY frontend frontend
COPY data data

# Người dùng không có quyền root
RUN useradd --create-home game && mkdir -p /app/backend/var && chown -R game /app/backend/var
USER game

WORKDIR /app/backend
ENV DATABASE_URL=sqlite:////app/backend/var/game.db
EXPOSE 8000
# AUTO_MIGRATE=true (mặc định) => schema được cập nhật lúc khởi động
# Một worker duy nhất: hub realtime, rate limit, cooldown đang nằm trong bộ nhớ tiến trình.
# IP thật sau reverse proxy: đặt TRUST_PROXY_HEADERS=true (app đọc phần tử cuối của X-Forwarded-For).
# Không dùng --forwarded-allow-ips=* vì khi đó uvicorn tin cả IP do client tự khai.
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --workers 1"]
