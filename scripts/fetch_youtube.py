#!/usr/bin/env python3
"""
Fetch YouTube channel statistics AND per-video analytics (outliers, velocity,
engagement rate, Shorts vs long-form) using YouTube Data API v3.

Writes:
  - data/history.json  (channel-level daily time series)
  - data/videos.json   (per-channel video list + daily video view snapshots)

Zero external dependencies (Python standard library only).
"""

import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone, timedelta
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
CHANNELS_FILE = ROOT_DIR / "channels.json"
DATA_DIR = ROOT_DIR / "data"
HISTORY_FILE = DATA_DIR / "history.json"
VIDEOS_FILE = DATA_DIR / "videos.json"

API_CHANNELS = "https://www.googleapis.com/youtube/v3/channels"
API_PLAYLIST_ITEMS = "https://www.googleapis.com/youtube/v3/playlistItems"
API_VIDEOS = "https://www.googleapis.com/youtube/v3/videos"

BKK_TZ = timezone(timedelta(hours=7))
MAX_VIDEOS_PER_CHANNEL = 100
DURATION_RE = re.compile(r"^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$")


def api_get(base_url: str, params: dict) -> dict:
    url = f"{base_url}?{urllib.parse.urlencode(params)}"
    req = urllib.request.Request(url, headers={"User-Agent": "YT-Tracker-PWA/2.0"})
    try:
        with urllib.request.urlopen(req, timeout=25) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"YouTube API error ({exc.code}): {body}") from exc


def parse_duration_seconds(iso_dur: str) -> int:
    if not iso_dur:
        return 0
    m = DURATION_RE.match(iso_dur)
    if not m:
        return 0
    hours = int(m.group(1) or 0)
    minutes = int(m.group(2) or 0)
    seconds = int(m.group(3) or 0)
    return hours * 3600 + minutes * 60 + seconds


def fetch_channel_info(api_key: str, handle: str = "", channel_id: str = "") -> dict:
    params = {
        "part": "snippet,statistics,contentDetails",
        "key": api_key,
    }
    if channel_id:
        params["id"] = channel_id.strip()
    elif handle:
        clean_handle = handle.strip()
        if not clean_handle.startswith("@"):
            clean_handle = "@" + clean_handle
        params["forHandle"] = clean_handle
    else:
        raise ValueError("ต้องระบุ handle หรือ channelId อย่างน้อย 1 อย่างใน channels.json")

    payload = api_get(API_CHANNELS, params)
    items = payload.get("items") or []
    if not items:
        raise RuntimeError(f"ไม่พบช่อง YouTube สำหรับ handle={handle!r}, channelId={channel_id!r}")

    item = items[0]
    snippet = item.get("snippet", {})
    stats = item.get("statistics", {})
    content = item.get("contentDetails", {})
    thumbs = snippet.get("thumbnails", {})
    avatar = (
        thumbs.get("medium", {}).get("url")
        or thumbs.get("default", {}).get("url")
        or thumbs.get("high", {}).get("url")
        or ""
    )
    uploads_playlist = content.get("relatedPlaylists", {}).get("uploads", "")

    return {
        "channelId": item.get("id", ""),
        "title": snippet.get("title", ""),
        "handle": snippet.get("customUrl", handle),
        "avatar": avatar,
        "uploadsPlaylistId": uploads_playlist,
        "subscribers": int(stats.get("subscriberCount", 0)),
        "hiddenSubscriberCount": bool(stats.get("hiddenSubscriberCount", False)),
        "views": int(stats.get("viewCount", 0)),
        "videos": int(stats.get("videoCount", 0)),
    }


def fetch_channel_videos(api_key: str, uploads_playlist_id: str, max_videos: int = MAX_VIDEOS_PER_CHANNEL) -> list[dict]:
    if not uploads_playlist_id:
        return []

    video_ids: list[str] = []
    next_page = None

    while len(video_ids) < max_videos:
        batch_size = min(50, max_videos - len(video_ids))
        params = {
            "part": "contentDetails",
            "playlistId": uploads_playlist_id,
            "maxResults": batch_size,
            "key": api_key,
        }
        if next_page:
            params["pageToken"] = next_page

        data = api_get(API_PLAYLIST_ITEMS, params)
        for it in data.get("items") or []:
            vid = it.get("contentDetails", {}).get("videoId")
            if vid:
                video_ids.append(vid)

        next_page = data.get("nextPageToken")
        if not next_page:
            break

    if not video_ids:
        return []

    videos: list[dict] = []
    for i in range(0, len(video_ids), 50):
        chunk = video_ids[i : i + 50]
        data = api_get(
            API_VIDEOS,
            {
                "part": "snippet,statistics,contentDetails",
                "id": ",".join(chunk),
                "key": api_key,
            },
        )
        for item in data.get("items") or []:
            snippet = item.get("snippet", {})
            stats = item.get("statistics", {})
            content = item.get("contentDetails", {})
            thumbs = snippet.get("thumbnails", {})
            thumb = (
                thumbs.get("medium", {}).get("url")
                or thumbs.get("high", {}).get("url")
                or thumbs.get("default", {}).get("url")
                or ""
            )
            dur_sec = parse_duration_seconds(content.get("duration", ""))
            views = int(stats.get("viewCount", 0))
            likes = int(stats.get("likeCount", 0))
            comments = int(stats.get("commentCount", 0))
            videos.append(
                {
                    "id": item.get("id", ""),
                    "title": snippet.get("title", ""),
                    "publishedAt": snippet.get("publishedAt", ""),
                    "thumbnail": thumb,
                    "durationSec": dur_sec,
                    "isShort": dur_sec > 0 and dur_sec <= 65,
                    "views": views,
                    "likes": likes,
                    "comments": comments,
                }
            )

    return videos


def load_json(path: Path, default: dict) -> dict:
    if not path.exists():
        return default
    with path.open("r", encoding="utf-8") as f:
        data = json.load(f)
    if data.get("isDemo"):
        return default
    return data


def main() -> int:
    api_key = os.environ.get("YOUTUBE_API_KEY", "").strip()
    if not api_key:
        print("ERROR: กรุณาตั้งค่า environment variable ชื่อ YOUTUBE_API_KEY ก่อนรัน", file=sys.stderr)
        return 1

    if not CHANNELS_FILE.exists():
        print(f"ERROR: ไม่พบไฟล์ {CHANNELS_FILE}", file=sys.stderr)
        return 1

    with CHANNELS_FILE.open("r", encoding="utf-8") as f:
        config = json.load(f)

    channels_cfg = config.get("channels", [])
    if not channels_cfg:
        print("ERROR: ไม่มีรายการช่องใน channels.json", file=sys.stderr)
        return 1

    now_bkk = datetime.now(BKK_TZ)
    today_str = now_bkk.strftime("%Y-%m-%d")
    updated_iso = now_bkk.isoformat(timespec="seconds")

    history = load_json(HISTORY_FILE, {"isDemo": False, "updatedAt": "", "channels": {}})
    history["isDemo"] = False
    history["updatedAt"] = updated_iso
    history.setdefault("channels", {})

    videos_db = load_json(VIDEOS_FILE, {"updatedAt": "", "channels": {}})
    videos_db["updatedAt"] = updated_iso
    videos_db.setdefault("channels", {})

    succeeded = 0
    for cfg in channels_cfg:
        key = cfg.get("id") or cfg.get("handle") or cfg.get("channelId")
        try:
            info = fetch_channel_info(
                api_key=api_key,
                handle=cfg.get("handle", ""),
                channel_id=cfg.get("channelId", ""),
            )
        except Exception as exc:
            print(f"[WARN] ดึงข้อมูลช่อง {key} ไม่สำเร็จ: {exc}", file=sys.stderr)
            continue

        succeeded += 1

        # 1. Update channel daily history
        ch_entry = history["channels"].setdefault(
            key,
            {
                "id": key,
                "label": cfg.get("label") or info["title"],
                "channelId": info["channelId"],
                "title": info["title"],
                "handle": info["handle"],
                "avatar": info["avatar"],
                "daily": [],
            },
        )
        ch_entry["title"] = info["title"]
        ch_entry["label"] = cfg.get("label") or info["title"]
        ch_entry["channelId"] = info["channelId"]
        ch_entry["handle"] = info["handle"]
        ch_entry["avatar"] = info["avatar"]

        daily = ch_entry.setdefault("daily", [])
        record = {
            "date": today_str,
            "subscribers": info["subscribers"],
            "views": info["views"],
            "videos": info["videos"],
        }
        replaced = False
        for idx, row in enumerate(daily):
            if row.get("date") == today_str:
                daily[idx] = record
                replaced = True
                break
        if not replaced:
            daily.append(record)
        daily.sort(key=lambda r: r["date"])

        # 2. Fetch & update per-video analytics
        try:
            fetched_videos = fetch_channel_videos(api_key, info["uploadsPlaylistId"])
        except Exception as exc:
            print(f"[WARN] ดึงรายการคลิปของ {key} ไม่สำเร็จ: {exc}", file=sys.stderr)
            fetched_videos = []

        if fetched_videos:
            prev_ch_vids = videos_db["channels"].get(key, {}).get("videos", [])
            prev_map = {v["id"]: v for v in prev_ch_vids if v.get("id")}

            avg_views = (
                sum(v["views"] for v in fetched_videos) / len(fetched_videos)
                if fetched_videos
                else 0.0
            )

            enriched_videos = []
            for v in fetched_videos:
                prev_v = prev_map.get(v["id"], {})
                snap = dict(prev_v.get("dailyViews") or {})
                snap[today_str] = v["views"]
                # Keep only last 14 daily snapshots per video to keep JSON compact
                sorted_dates = sorted(snap.keys())[-14:]
                snap = {d: snap[d] for d in sorted_dates}

                # Calculate views gained since previous recorded day
                views_delta_day = 0
                if len(sorted_dates) >= 2:
                    prev_date = sorted_dates[-2]
                    views_delta_day = max(0, snap[today_str] - snap[prev_date])

                # Age & average views/day since publish
                age_days = 1.0
                if v["publishedAt"]:
                    try:
                        pub_dt = datetime.fromisoformat(v["publishedAt"].replace("Z", "+00:00"))
                        age_days = max(1.0, (now_bkk.astimezone(timezone.utc) - pub_dt).total_seconds() / 86400.0)
                    except ValueError:
                        age_days = 1.0

                views_per_day = round(v["views"] / age_days, 1)
                outlier = round(v["views"] / avg_views, 2) if avg_views > 0 else 1.0
                eng_rate = round(((v["likes"] + v["comments"]) / v["views"]) * 100.0, 2) if v["views"] > 0 else 0.0

                enriched_videos.append(
                    {
                        **v,
                        "viewsToday": views_delta_day,
                        "viewsPerDay": views_per_day,
                        "outlier": outlier,
                        "engRate": eng_rate,
                        "dailyViews": snap,
                    }
                )

            videos_db["channels"][key] = {
                "id": key,
                "title": info["title"],
                "avgViews": round(avg_views, 1),
                "totalFetched": len(enriched_videos),
                "videos": enriched_videos,
            }

        print(
            f"[OK] {info['title']} ({today_str}): "
            f"{info['subscribers']:,} subs | {info['views']:,} views | "
            f"{info['videos']:,} videos ({len(fetched_videos)} analyzed)"
        )

    if succeeded == 0:
        print("ERROR: ดึงข้อมูลไม่สำเร็จสักช่อง ยกเลิกการบันทึกไฟล์", file=sys.stderr)
        return 1

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    with HISTORY_FILE.open("w", encoding="utf-8") as f:
        json.dump(history, f, ensure_ascii=False, indent=2)
    with VIDEOS_FILE.open("w", encoding="utf-8") as f:
        json.dump(videos_db, f, ensure_ascii=False, indent=2)

    print(f"Saved {HISTORY_FILE} and {VIDEOS_FILE}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
