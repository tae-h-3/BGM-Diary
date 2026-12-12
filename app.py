import os
import base64
import cv2
import numpy as np
import tensorflow as tf
from flask import Flask, render_template, request, jsonify
from recommend import recommend_songs, diary_insight      # [추가]
from youtube import search_video_id, search_song, mark_bad, YouTubeQuotaError        # [추가]
from concurrent.futures import ThreadPoolExecutor

app = Flask(__name__)

@app.after_request
def add_referrer_policy(resp):
    resp.headers['Referrer-Policy'] = 'strict-origin-when-cross-origin'
    return resp

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
# 표정 분류 모델: 사용자가 제공한 모델 파일을 그대로 사용
EMOTION_MODEL_FILE = 'my_final.keras'
model = tf.keras.models.load_model(os.path.join(BASE_DIR, EMOTION_MODEL_FILE))


# ===== 감정 가중치 (제공된 app.py 설정) =====
# CLASSES = ['angry', 'disgust', 'fear', 'happy', 'neutral', 'sad', 'surprise']
EMOTION_WEIGHTS = {
    0: 2.0,      # angry
    1: 0.7,      # disgust
    2: 0.0,      # fear (앱에서 사용 안 함)
    3: 1.4,      # happy
    4: 0.1,      # neutral
    5: 1.4,      # sad
    6: 1.0,      # surprise
}
# ===================================================

FEAR_IDX = 2
NEUTRAL_IDX = 4

face_cascade = cv2.CascadeClassifier(
    cv2.data.haarcascades + 'haarcascade_frontalface_default.xml'
)

EMOTIONS = ['Angry', 'Disgust', 'Fear', 'Happy', 'Neutral', 'Sad', 'Surprise']
VALID_EMOTIONS = {'Neutral', 'Happy', 'Sad', 'Angry', 'Disgust', 'Surprise'}  # [추가]


@app.route('/')
def index():
    return render_template('index.html')


@app.route('/config', methods=['GET'])
def config():
    """약한 표정 인식을 위한 설정값을 HTML에 전달"""
    return jsonify({
        'NEUTRAL_WEIGHT': EMOTION_WEIGHTS[NEUTRAL_IDX]
    })


@app.route('/predict', methods=['POST'])
def predict():
    # 브라우저가 보낸 웹캠 프레임(base64 JPEG)을 받아 감정 예측
    data = request.get_json()
    img_bytes = base64.b64decode(data['image'].split(',')[1])
    frame = cv2.imdecode(np.frombuffer(img_bytes, np.uint8), cv2.IMREAD_COLOR)
    frame = cv2.flip(frame, 1)  # 학습 때와 같은 방식으로 좌우 반전
    gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)

    faces = face_cascade.detectMultiScale(gray, scaleFactor=1.1, minNeighbors=5, minSize=(30, 30))
    if len(faces) == 0:
        return jsonify({'face': False})

    # 가장 큰 얼굴 하나만 사용
    x, y, w, h = max(faces, key=lambda f: f[2] * f[3])
    roi = cv2.resize(gray[y:y + h, x:x + w], (48, 48)) / 255.0
    pred = model.predict(roi.reshape(1, 48, 48, 1), verbose=0)[0]
    
    # ===== 약한 표정 인식 규칙: 감정별 가중치 적용 =====
    pred_adj = pred.copy()
    for i in range(len(pred_adj)):
        pred_adj[i] *= EMOTION_WEIGHTS[i]
    idx = int(np.argmax(pred_adj))
    # ===================================================

    return jsonify({
        'face': True,
        'emotion': EMOTIONS[idx],
        'confidence': float(pred[idx]) * 100,
        'probs': {EMOTIONS[i]: float(pred[i]) for i in range(len(EMOTIONS))}   # [추가]
    })


# [추가] 아래 /recommend 엔드포인트 전체
@app.route('/recommend', methods=['POST'])
def recommend():
    # 요청: {"emotion": "Sad", "mbti": "INFP", "favorite": "aruarian dance - nujabes", "exclude": [...]}
    data = request.get_json() or {}
    emotion = data.get('emotion')
    mbti = data.get('mbti', '')
    favorite = data.get('favorite', '')
    exclude = data.get('exclude', [])
    region = data.get('region', 'mix')   # [추가]

    if emotion not in VALID_EMOTIONS:
        return jsonify({'error': f'지원하지 않는 감정입니다: {emotion}'}), 400

    # 퍼가기가 막힌 곡도 추천 목록에는 남기고, YouTube 검색 링크로 열 수 있게 해요.
    WANT = 3
    result, tried, fallback = [], set(), []
    quota = {'hit': False}   # 유튜브 사용량을 다 쓰면 더 찾지 않음
    for round_no in range(3):
        try:
            songs = recommend_songs(emotion, mbti, favorite, list(exclude) + sorted(tried), region,
                                    count=5)
        except Exception as e:
            print(f'[추천 오류] {type(e).__name__}: {e}')   # [추가] 서버 창에 상세 내용 출력
            if not fallback and not result:
                return jsonify({'error': f'추천 실패: {type(e).__name__}'}), 502
            break

        candidates = []
        for s_ in songs if isinstance(songs, list) else []:
            if not isinstance(s_, dict) or not s_.get('title') or not s_.get('artist'):
                continue
            name = f"{s_['title']} - {s_['artist']}"
            if name in tried:
                continue
            tried.add(name)
            candidates.append(s_)

        def find(song):
            if quota['hit']:
                return None, False
            try:
                return search_song(song['title'], song['artist'])
            except YouTubeQuotaError:
                quota['hit'] = True
                return None, False
            except Exception as e:
                print(f'  [영상 검색 오류] {song["title"]}: {type(e).__name__}')
                return None, False

        # 필요한 만큼만 동시에 찾고, 모자라면 다음 후보를 이어서 찾음 (유튜브 할당량 아끼기)
        i = 0
        while len(result) < WANT and i < len(candidates) and not quota['hit']:
            batch = candidates[i:i + (WANT - len(result))]
            i += len(batch)
            with ThreadPoolExecutor(max_workers=len(batch)) as pool:
                found = list(pool.map(find, batch))
            for song, (vid, verified) in zip(batch, found):
                if vid and all(r['videoId'] != vid for r in result):
                    result.append({'title': song['title'], 'artist': song['artist'], 'videoId': vid})
                elif verified and all(r['title'] != song['title'] or r['artist'] != song['artist'] for r in fallback):
                    fallback.append({'title': song['title'], 'artist': song['artist'], 'videoId': None})
        if len(result) >= WANT:
            break
        if not quota['hit'] and round_no < 2:
            print(f'  [추천] {len(result)}곡만 찾아서 한 번 더 추천받아요')

    # 임베드 허용 영상이 부족해도 노래 추천은 3곡을 채워요. 영상은 검색 결과에서 고를 수 있어요.
    result_ids = {song['videoId'] for song in result}
    for song in fallback:
        if len(result) >= WANT:
            break
        if song['videoId'] not in result_ids:
            result.append(song)
            result_ids.add(song['videoId'])

    if not result:
        if quota['hit']:
            print('  [추천] 오늘 유튜브 검색 사용량을 다 썼어요 (한국 시간 오후 5시에 다시 채워짐)')
            return jsonify({'error': '오늘 노래 검색 횟수를 다 썼어요', 'reason': 'quota'}), 503
        return jsonify({'error': '재생할 영상을 찾지 못했습니다'}), 502

    return jsonify({'songs': result[:WANT]})


# 브라우저에서 재생이 막힌 영상을 알려주면, 같은 노래의 다른 영상을 찾아요
# 요청: {"title": "곡명", "artist": "가수", "bad": ["막힌 영상 ID", ...]}
@app.route('/replace-video', methods=['POST'])
def replace_video():
    data = request.get_json() or {}
    title = str(data.get('title', '')).strip()[:100]
    artist = str(data.get('artist', '')).strip()[:100]
    bad = [str(v)[:20] for v in (data.get('bad') or []) if isinstance(v, str)][:10]
    if not title or not artist or not bad:
        return jsonify({'error': '곡 정보가 부족해요'}), 400
    for vid in bad:
        mark_bad(title, artist, vid)
    try:
        video_id = search_video_id(title, artist, exclude_ids=bad, max_queries=3)
    except YouTubeQuotaError:
        return jsonify({'error': '오늘 노래 검색 횟수를 다 썼어요', 'reason': 'quota'}), 503
    except Exception as e:
        print(f'[다른 영상 찾기 오류] {type(e).__name__}: {e}')
        video_id = None
    if not video_id:
        return jsonify({'error': '다른 영상을 찾지 못했어요'}), 404
    return jsonify({'videoId': video_id})



# 일기를 읽고 제목 / 표정 vs 일기 한 줄 / 어울리는 노래 한 곡
# 요청: {"diary": "...", "emotion": "Sad", "mbti": "INFP", "region": "mix",
#        "exclude": ["곡 - 가수", ...], "mode": "full" 또는 "title"}
DIARY_SONG_MIN = 50   # 이 글자 수 이상일 때만 노래를 추천


@app.route('/diary-ai', methods=['POST'])
def diary_ai():
    data = request.get_json() or {}
    diary = str(data.get('diary', '')).strip()
    emotion = data.get('emotion')
    mode = data.get('mode', 'full')
    if emotion not in VALID_EMOTIONS:
        return jsonify({'error': f'지원하지 않는 감정입니다: {emotion}'}), 400
    if len(diary) < 5:
        return jsonify({'error': '일기가 너무 짧아요'}), 400
    want_song = mode == 'full' and len(diary) >= DIARY_SONG_MIN
    exclude = data.get('exclude', [])
    if not isinstance(exclude, list):
        exclude = []

    try:
        result = diary_insight(diary, emotion, str(data.get('mbti', ''))[:4],
                               data.get('region', 'mix'), exclude[:20], want_song)
    except Exception as e:
        print(f'[일기 AI 오류] {type(e).__name__}: {e}')
        return jsonify({'error': f'AI 분석 실패: {type(e).__name__}'}), 502

    if want_song:
        song = result['song']
        try:
            video_id = search_video_id(song['title'], song['artist'])
        except Exception:
            video_id = None
        if video_id:
            song['videoId'] = video_id
        else:
            result.pop('song')   # 영상을 못 찾으면 노래 카드는 보여주지 않음
    return jsonify(result)


if __name__ == '__main__':
    app.run(debug=False, port=3000)
