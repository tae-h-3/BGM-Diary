import os, json, time, threading, re, unicodedata
import httpx

CACHE_FILE = "video_cache_v2.json"   # 예전 캐시(video_cache.json)는 쓰지 않음
REGION = "KR"
API = "https://www.googleapis.com/youtube/v3"


CACHE_LOCK = threading.Lock()   # 여러 곡을 동시에 찾을 때 캐시 파일이 꼬이지 않게
BAD_KEY = "__bad__"             # 재생이 막힌 것으로 확인된 영상 ID 목록

_MATCH_STOP_WORDS = {
    "official", "audio", "music", "video", "lyrics", "lyric", "mv", "m", "v",
    "topic", "visualizer", "hd", "4k", "feat", "ft", "the", "and", "of", "a", "an",
    "가사", "공식", "뮤직비디오", "노래", "음원", "곡", "주제곡",
}
_NON_FULL_TRACK_WORDS = {
    "teaser", "preview", "trailer", "short", "shorts", "highlights", "clip",
    "reaction", "review", "interview", "behind", "making", "challenge", "practice",
    "instrumental", "karaoke", "cover", "playlist", "medley", "compilation", "mashup",
    "nonstop", "티저", "예고", "예고편", "미리보기", "프리뷰", "선공개", "하이라이트",
    "반응", "리액션", "인터뷰", "메이킹", "챌린지", "연습", "커버", "반주", "노래방",
    "플레이리스트", "메들리", "모음", "추천곡",
}


def load_cache():
    if os.path.exists(CACHE_FILE):
        try:
            with open(CACHE_FILE, "r", encoding="utf-8") as f:
                return json.load(f)
        except (OSError, ValueError):
            return {}
    return {}


def save_cache(cache):
    try:
        with open(CACHE_FILE, "w", encoding="utf-8") as f:
            json.dump(cache, f, ensure_ascii=False, indent=2)
    except OSError as e:
        print(f"  캐시 저장 실패: {e}")


class YouTubeQuotaError(Exception):
    """오늘 쓸 수 있는 유튜브 API 사용량을 다 썼을 때"""


QUOTA_REASONS = {"quotaExceeded", "dailyLimitExceeded", "rateLimitExceeded", "userRateLimitExceeded"}


def _error_reason(res):
    try:
        return res.json()["error"]["errors"][0]["reason"]
    except Exception:
        return "unknown"


def request_with_retry(url, params, tries=3):
    for attempt in range(tries):
        try:
            res = httpx.get(url, params=params, timeout=15)
            res.raise_for_status()
            return res
        except httpx.HTTPStatusError as e:  # 400·403 등: 다시 시도해도 똑같으니 바로 원인 출력
            reason = _error_reason(e.response)
            print(f"  유튜브 API 오류 {e.response.status_code} ({reason})")
            if reason in QUOTA_REASONS:
                raise YouTubeQuotaError(reason) from e
            raise
        except httpx.TransportError as e:  # 연결 끊김, 타임아웃 등
            print(f"  네트워크 오류({type(e).__name__}), 재시도 {attempt + 1}/{tries}")
            if attempt == tries - 1:
                raise
            time.sleep(1.5)


def is_playable(item):
    """퍼가기 허용 + 공개 영상 + 한국에서 차단되지 않은 영상인지 확인"""
    status = item.get("status", {})
    if not status.get("embeddable", False):
        return False
    if status.get("privacyStatus") != "public":
        return False
    restriction = item.get("contentDetails", {}).get("regionRestriction")
    if restriction:
        if REGION in restriction.get("blocked", []):
            return False
        if "allowed" in restriction and REGION not in restriction["allowed"]:
            return False
    return True


def _cache_key(title, artist):
    return f"{title}|{artist}".lower()


def _words(value):
    text = unicodedata.normalize("NFKC", str(value or "")).lower()
    return [word for word in re.findall(r"[^\W_]+", text, flags=re.UNICODE)
            if word not in _MATCH_STOP_WORDS and not word.isdigit()]


def _contains_compact_phrase(words, phrase):
    return bool(phrase) and "".join(phrase) in "".join(words)


def _track_attribution(title, artist, video_title):
    """Prefer an explicit `artist - track` / `track - artist` pairing in the video title."""
    text = unicodedata.normalize("NFKC", str(video_title or "")).lower()
    title_words = _words(title)
    artist_words = _words(artist)
    if not title_words or not artist_words:
        return 0

    title_expr = r"\s*".join(re.escape(word) for word in title_words)
    artist_expr = r"\s*".join(re.escape(word) for word in artist_words)
    separator = r"\s*[-–—|:]\s*"
    if re.search(artist_expr + separator + title_expr, text):
        return 2
    if re.search(title_expr + separator + artist_expr, text):
        return 2

    # If the title explicitly names a different track after the artist, don't
    # mistake an earlier event/playlist word for the song (e.g. fireworks footage).
    after_artist = re.search(artist_expr + separator + r"(?P<track>[^|:()\[\]{}]+)", text)
    if after_artist:
        section_words = _words(after_artist.group("track"))
        if section_words and not _contains_compact_phrase(section_words, title_words):
            return -1
    return 0


def _song_match_score(title, artist, item):
    """제목·아티스트가 맞는 전체 곡 영상만 점수화하고 예고/클립은 거릅니다."""
    snippet = item.get("snippet", {})
    video_title = snippet.get("title", "")
    title_words = _words(title)
    artist_words = _words(artist)
    video_words = set(_words(video_title))
    channel_words = set(_words(snippet.get("channelTitle", "")))

    if not title_words or not artist_words:
        return None
    raw_video_words = set(re.findall(r"[^\W_]+", unicodedata.normalize("NFKC", video_title).lower(), re.UNICODE))
    raw_title_words = set(re.findall(r"[^\W_]+", unicodedata.normalize("NFKC", str(title)).lower(), re.UNICODE))
    if (raw_video_words & _NON_FULL_TRACK_WORDS) - raw_title_words:
        return None

    title_ratio = len(set(title_words) & video_words) / len(set(title_words))
    artist_ratio = len(set(artist_words) & (video_words | channel_words)) / len(set(artist_words))
    if title_ratio < 0.8 or artist_ratio < 0.5:
        return None

    relation = _track_attribution(title, artist, video_title)
    artist_in_channel = len(set(artist_words) & channel_words) / len(set(artist_words)) >= 0.5
    if relation < 0 or (relation == 0 and not artist_in_channel):
        return None
    return title_ratio * 4 + artist_ratio * 2 + relation


def mark_bad(title, artist, video_id):
    """재생이 막힌 영상은 기억해 두고, 캐시에 있으면 지워서 다음엔 다른 영상을 찾게 해요."""
    with CACHE_LOCK:
        cache = load_cache()
        bad = set(cache.get(BAD_KEY, []))
        bad.add(video_id)
        cache[BAD_KEY] = sorted(bad)
        key = _cache_key(title, artist)
        if cache.get(key) == video_id:
            del cache[key]
        save_cache(cache)


def search_song(title, artist, exclude_ids=(), max_queries=2):
    """
    곡명·아티스트가 영상 제목과 맞는지 확인하고, 퍼가기 가능한 영상이 있으면 ID를 돌려줘요.
    정확한 곡은 확인했지만 퍼가기가 막혔으면 (None, True)를 돌려줘요.
    exclude_ids: 이미 재생이 막힌 것으로 확인된 영상 (제외)
    ※ 유튜브 검색은 한 번에 할당량 100을 써요 (하루 기본 10,000). 그래서 검색어는 최대 max_queries개만 써요.
    """
    key = _cache_key(title, artist)
    with CACHE_LOCK:
        cache = load_cache()
    bad = set(cache.get(BAD_KEY, [])) | set(exclude_ids)
    api_key = os.environ["YOUTUBE_API_KEY"]
    cached_id = cache.get(key)
    if cached_id and cached_id not in bad:
        # 기존 캐시도 제목과 아티스트를 다시 확인해 엉뚱한 영상은 재사용하지 않아요.
        res = request_with_retry(
            f"{API}/videos",
            params={"part": "snippet,status,contentDetails", "id": cached_id, "key": api_key},
        )
        cached_items = res.json().get("items", [])
        if cached_items and is_playable(cached_items[0]) and _song_match_score(title, artist, cached_items[0]) is not None:
            return cached_id, True
        bad.add(cached_id)
        with CACHE_LOCK:
            cache = load_cache()
            if cache.get(key) == cached_id:
                del cache[key]
                save_cache(cache)

    queries = [
        f"{artist} {title} official audio",   # 1) 공식 오디오 위주
        f"{artist} {title}",                  # 2) 그냥 곡 이름 (뮤직비디오, 라이브 등)
        f"{title} {artist} lyrics",           # 3) 가사 영상 (퍼가기가 열려 있는 경우가 많아요)
    ][:max_queries]

    verified = False
    for q in queries:
        # 먼저 후보를 넓게 찾고, 실제 곡명·가수와 퍼가기 가능 여부를 각각 확인해요.
        res = request_with_retry(
            f"{API}/search",
            params={
                "part": "snippet",
                "q": q,
                "type": "video",
                "maxResults": 8,
                "key": api_key,
            },
        )
        ids = [it["id"]["videoId"] for it in res.json().get("items", []) if it["id"]["videoId"] not in bad]
        if not ids:
            continue

        # 후보의 실제 상태 확인 (할당량 1)
        res = request_with_retry(
            f"{API}/videos",
            params={"part": "snippet,status,contentDetails", "id": ",".join(ids), "key": api_key},
        )
        details = {it["id"]: it for it in res.json().get("items", [])}

        # 곡명·아티스트가 맞는 결과만 검증 완료로 보고, 예고편/클립은 제외
        matches = []
        for vid in ids:
            item = details.get(vid)
            if item:
                score = _song_match_score(title, artist, item)
                if score is not None:
                    verified = True
                    if is_playable(item):
                        matches.append((score, vid))
        if matches:
            _, video_id = max(matches, key=lambda match: match[0])
            with CACHE_LOCK:
                cache = load_cache()
                cache[key] = video_id
                save_cache(cache)
            return video_id, True
    return None, verified


def search_video_id(title, artist, exclude_ids=(), max_queries=2):
    """퍼가기 가능한 검증 완료 영상 ID를 돌려줘요."""
    video_id, _ = search_song(title, artist, exclude_ids, max_queries)
    return video_id

if __name__ == "__main__":
    from recommend import recommend_songs

    songs = recommend_songs("Sad", "INFP", "aruarian dance - nujabes")
    for s in songs:
        vid = search_video_id(s["title"], s["artist"])
        print(s["title"], "-", s["artist"], "→", vid)
        print("  https://www.youtube.com/watch?v=" + str(vid))
