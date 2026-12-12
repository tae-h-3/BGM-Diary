# 오늘의 BGM 일기 - 배포용 컨테이너 (Google Cloud Run 등에서 사용. Cloud Run이 PORT를 정해줘요)
FROM python:3.13-slim

# OpenCV가 쓰는 시스템 라이브러리
RUN apt-get update \
 && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 \
 && rm -rf /var/lib/apt/lists/*

# root가 아닌 일반 사용자로 실행해요
RUN useradd -m -u 1000 user
USER user
ENV HOME=/home/user \
    PATH=/home/user/.local/bin:$PATH \
    PYTHONUNBUFFERED=1 \
    TF_CPP_MIN_LOG_LEVEL=2 \
    PORT=7860
WORKDIR /home/user/app

# 패키지를 먼저 설치해서, 코드만 바뀌었을 때는 다시 설치하지 않게 해요
COPY --chown=user requirements.txt .
RUN pip install --no-cache-dir --upgrade pip \
 && pip install --no-cache-dir -r requirements.txt gunicorn

COPY --chown=user . .

EXPOSE 7860
# 정식 서버(gunicorn)로 실행. 모델이 커서 작업자 1개 + 스레드 4개, 추천이 느릴 수 있어 제한 시간 120초
CMD gunicorn --bind 0.0.0.0:${PORT} --workers 1 --threads 4 --timeout 120 app:app
