<div align="center">

# 🎧 오늘의 BGM 일기

**표정으로 오늘의 기분을 읽고, 어울리는 노래를 들으며 쓰는 그림일기**

<img src="docs/images/hero.png" alt="오늘의 BGM 일기 화면" width="100%">

![Python](https://img.shields.io/badge/Python-3.13-3776AB?logo=python&logoColor=white)
![Flask](https://img.shields.io/badge/Flask-3.1-000000?logo=flask&logoColor=white)
![TensorFlow](https://img.shields.io/badge/TensorFlow-2.22-FF6F00?logo=tensorflow&logoColor=white)
![OpenCV](https://img.shields.io/badge/OpenCV-4-5C3EE8?logo=opencv&logoColor=white)
![Gemini](https://img.shields.io/badge/Google_Gemini-API-8E75B2?logo=googlegemini&logoColor=white)
![YouTube](https://img.shields.io/badge/YouTube_Data-API_v3-FF0000?logo=youtube&logoColor=white)
![Cloud Run](https://img.shields.io/badge/Google_Cloud-Run-4285F4?logo=googlecloud&logoColor=white)

</div>

---

## 📖 소개

> 노래 추천 앱에서, **감정 일기**로.

처음에는 *"표정을 읽고 노래를 틀어 주는 시스템"*으로 시작했어요.
하지만 노래를 한 번 듣고 끝나면 남는 게 없었죠. 그래서 **그날의 얼굴 · 감정 · 노래 · 일기**를 한 장에 담아 달력에 스티커처럼 모으고, 한 달의 감정을 리포트로 돌아볼 수 있게 바꿨어요.

```
📸 표정 촬영  →  🎵 노래 3곡 추천  →  ✍️ 노래 들으며 일기 쓰기  →  ✨ AI 제목·추천곡  →  📅 달력 스티커 · 월간 리포트
```

---

## ✨ 주요 기능

<table>
<tr>
<td width="50%" valign="top">

### 1. 표정으로 오늘의 기분 읽기
웹캠으로 표정을 몇 초간 읽어 **6가지 감정**(평온·기쁨·슬픔·화남·불쾌·놀람) 중 하나를 판정해요. 표정 확인이 끝나면 **3-2-1 찰칵!** 일기에 들어갈 사진을 찍어요.

카메라가 없으면 **기분을 직접 고를** 수도 있어요.

</td>
<td width="50%"><img src="docs/images/capture.png" alt="표정 촬영 화면"></td>
</tr>
<tr>
<td width="50%"><img src="docs/images/recommend.png" alt="노래 추천 화면"></td>
<td width="50%" valign="top">

### 2. 감정에 맞는 노래 3곡
**Gemini**가 감정 · MBTI · 내가 좋아하는 노래를 보고 후보를 고르고, **YouTube**에서 곡명과 가수가 맞는 영상을 찾아 바로 재생해요.

- 다른 사이트 재생이 막힌 영상은 **같은 노래의 다른 영상**으로 자동 교체
- 그래도 안 되면 YouTube 검색으로 연결

</td>
</tr>
<tr>
<td width="50%" valign="top">

### 3. 노래를 들으며 일기 쓰기
고른 노래가 계속 흘러나오는 동안 일기를 써요. 쓰는 내용은 **자동 저장**돼서 창을 닫아도 이어 쓸 수 있어요.

</td>
<td width="50%"><img src="docs/images/write.png" alt="일기 쓰기 화면"></td>
</tr>
<tr>
<td width="50%"><img src="docs/images/diary.png" alt="완성된 일기 화면"></td>
<td width="50%" valign="top">

### 4. AI가 마무리해 주는 하루 한 장
일기를 다 쓰면 AI가 내용을 읽고
- 제목을 비워 두면 **제목을 지어 주고**
- 일기와 어울리는 **노래 한 곡을 더 추천**해요

**이미지로 저장**해서 SNS에 공유할 수도 있어요.

</td>
</tr>
<tr>
<td width="50%" valign="top">

### 5. 달력에 모이는 감정 스티커
기록한 날은 그날의 감정 스티커가 달력에 붙어요. 이번 달 기분 비율도 한눈에 보여요.

</td>
<td width="50%"><img src="docs/images/calendar.png" alt="달력 화면"></td>
</tr>
<tr>
<td width="50%"><img src="docs/images/report.png" alt="월간 리포트 화면"></td>
<td width="50%" valign="top">

### 6. 월간 감정 리포트
한 달 동안 가장 많았던 기분, 날짜별 감정 흐름, **기분마다 가장 많이 들은 노래**를 정리해 줘요.

</td>
</tr>
</table>

### 📱 모바일에서도

<img src="docs/images/mobile.png" alt="모바일 화면" width="100%">

> 화면 속 얼굴은 README용 예시 그림이에요.

---

## 🧩 시스템 구조

```mermaid
flowchart LR
    subgraph Browser["🌐 브라우저"]
        UI["화면<br/>HTML · CSS · JS"]
        DB[("IndexedDB<br/>일기 · 사진")]
        YT["YouTube<br/>플레이어"]
    end
    subgraph Server["🐍 Flask 서버 (Cloud Run)"]
        P["/predict<br/>표정 → 감정"]
        R["/recommend<br/>노래 3곡"]
        V["/replace-video<br/>막힌 영상 교체"]
        D["/diary-ai<br/>제목 · 추천곡"]
        M["TensorFlow<br/>감정 모델"]
    end
    G["Google Gemini"]
    Y["YouTube Data API"]

    UI -- 웹캠 프레임 --> P --> M
    UI --> R --> G
    R --> Y
    UI --> V --> Y
    UI --> D --> G
    UI <--> DB
    UI --> YT
```

| 주소 | 하는 일 |
|---|---|
| `POST /predict` | 웹캠 프레임에서 얼굴을 찾아(OpenCV) 감정 확률을 계산 |
| `POST /recommend` | Gemini로 후보 곡을 받고, YouTube에서 재생 가능한 영상을 찾아 3곡 반환 |
| `POST /replace-video` | 재생이 막힌 영상 대신 같은 노래의 다른 영상 검색 |
| `POST /diary-ai` | 일기를 읽고 제목 · 한 줄 코멘트 · 어울리는 노래 추천 |

---

## 🧠 감정 인식 모델

```mermaid
flowchart LR
    A["웹캠 프레임"] --> B["얼굴 찾기<br/>OpenCV Haar"]
    B --> C["48×48 흑백"]
    C --> D["CNN 모델<br/>my_final.keras"]
    D --> E["7가지 확률"]
    E --> F["감정별 가중치"]
    F --> G["6가지 감정 판정"]
```

- **모델:** FER-2013으로 학습한 CNN을 바탕으로 추가 학습한 `my_final.keras`
- **판정:** 7가지 감정 중 *두려움*은 쓰지 않고, 약한 표정도 잡도록 **평온 점수는 낮게** 반영

| 감정 | 화남 | 불쾌 | 두려움 | 기쁨 | 평온 | 슬픔 | 놀람 |
|---|---|---|---|---|---|---|---|
| 가중치 | 2.0 | 0.7 | 0 | 1.4 | 0.1 | 1.4 | 1.0 |

> 📦 **모델 파일은 이 저장소에 없어요.** 학습 데이터(FER-2013, AI Hub 한국인 감정인식 데이터)의 이용 조건 때문에 `.keras` 파일은 공개하지 않았어요.

<details>
<summary>📂 실험했던 다른 모델</summary>

| 파일 | 설명 |
|---|---|
| `best_emotion_model.keras` | FER-2013으로 학습한 기본 모델 |
| `emotion_kr.keras` | AI Hub 한국인 감정인식 데이터로 전체 재학습한 모델 |

두 모델을 합쳐 쓰는 방식(놀람·불쾌는 기본 모델, 나머지는 한국인 모델)도 실험했어요. 이때 한국인 얼굴 정확도가 71.4% → 82.8%로 올랐어요.

</details>

---

## 🎵 노래 추천이 3곡을 채우는 방법

```mermaid
flowchart TD
    A["Gemini에 후보 5곡 요청"] --> B["YouTube 검색"]
    B --> C{"곡명 · 가수가<br/>맞는 영상?"}
    C -- 아니오 --> B
    C -- 예 --> D{"다른 사이트에서<br/>재생 가능?"}
    D -- 예 --> E["✅ 추천 목록에 추가"]
    D -- 아니오 --> F["🔗 YouTube 검색 링크로 추가"]
    E --> G{"3곡 채웠나?"}
    F --> G
    G -- 아니오 --> A
    G -- 예 --> H["화면에 3곡 표시"]
```

- 티저 · 커버 · 노래방 · 리액션 영상은 걸러내요.
- 한 번 찾은 영상은 `video_cache_v2.json`에 저장해서 YouTube API 사용량을 아껴요.
- 재생 중에 막히면(오류 101 · 150) 같은 노래의 다른 영상을 다시 찾아요.

---

## 🔒 개인정보

- **일기와 사진은 내 브라우저(IndexedDB)에만 저장**돼요. 서버에는 저장하지 않아요.
- 표정을 읽을 때 웹캠 프레임을 서버로 보내지만, 감정을 계산한 뒤 바로 버려요.
- 로그인이 없고, 설정에서 **백업 받기 · 전체 삭제**를 할 수 있어요.

---

## 🛠 기술 스택

| 분야 | 사용 기술 |
|---|---|
| 프론트엔드 | HTML, CSS, JavaScript (프레임워크 없음), IndexedDB, Canvas, YouTube IFrame API |
| 백엔드 | Python 3.13, Flask, Gunicorn |
| AI | TensorFlow / Keras (감정 인식), OpenCV (얼굴 검출), Google Gemini (노래 추천 · 일기 분석) |
| 외부 API | YouTube Data API v3 |
| 배포 | Docker, Google Cloud Run |

---

## 📁 폴더 구조

```
BGM_AI/
├── app.py                  # Flask 서버 (감정 판정 · 추천 · 일기 AI)
├── recommend.py            # Gemini 노래 추천 · 일기 분석
├── youtube.py              # YouTube 영상 검색 · 검증 · 캐시
├── templates/index.html    # 화면 구조
├── static/
│   ├── style.css           # 디자인
│   └── app.js              # 화면 동작
├── my_final.keras          # 감정 인식 모델 (저장소에는 없음)
├── video_cache_v2.json     # 찾아 둔 YouTube 영상
├── requirements.txt        # 패키지 버전
├── Dockerfile              # 배포용 컨테이너
└── docs/images/            # README 이미지
```

---

## 🚀 실행 방법

### 로컬

> ⚠️ 실행하려면 감정 인식 모델 `my_final.keras`를 프로젝트 폴더에 직접 넣어야 해요. (이 저장소에는 포함되지 않아요)

```bash
python3.13 -m venv venv
source venv/bin/activate          # Windows: venv\Scripts\activate
pip install -r requirements.txt

export GEMINI_API_KEY="본인 키"    # https://aistudio.google.com
export YOUTUBE_API_KEY="본인 키"   # Google Cloud Console → YouTube Data API v3

python app.py                     # http://localhost:3000
```

> ⚠️ API 키는 코드나 파일에 적지 말고 환경변수로만 넣어 주세요.

### 배포 (Google Cloud Run)

```bash
gcloud run deploy bgm-diary --source . --region us-central1 \
  --allow-unauthenticated --memory 2Gi --cpu 1 --timeout 120 --max-instances 1
```

API 키는 Cloud Run 콘솔 → 서비스 → **새 버전 수정 및 배포 → 변수 및 보안 비밀**에서 넣어요.

---

<div align="center">

**팀 A+** · 오늘의 BGM 일기

</div>
