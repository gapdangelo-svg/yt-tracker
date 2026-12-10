#!/usr/bin/env python3
"""
Fetch daily YouTube channel statistics (subscribers, views, video count)
using YouTube Data API v3 and append them to data/history.json.

Zero external dependencies (Python standard library only).
"""

import json
import os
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
API_BASE = "https://www.googleapis.com/youtube/v3/channels"
BKK_TZ = timezone(timedelta(hours=7))


def fetch_channel_stats(api_key: str, handle: str = "", channel_id: str = "") -> dict:
    params = {
        "part": "snippet,statistics",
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

    url = f"{API_BASE}?{urllib.parse.urlencode(params)}"
    req = urllib.request.Request(url, headers={"User-Agent": "YT-Tracker-PWA/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"YouTube API error ({exc.code}): {body}") from exc

    items = payload.get("items") or []
    if not items:
        raise RuntimeError(f"ไม่พบช่อง YouTube สำหรับ handle={handle!r}, channelId={channel_id!r}")

    item = items[0]
    snippet = item.get("snippet", {})
    stats = item.get("statistics", {})
    thumbs = snippet.get("thumbnails", {})
    avatar = (
        thumbs.get("medium", {}).get("url")
        or thumbs.get("default", {}).get("url")
        or thumbs.get("high", {}).get("url")
        or ""
    )

    return {
        "channelId": item.get("id", ""),
        "title": snippet.get("title", ""),
        "handle": snippet.get("customUrl", handle),
        "avatar": avatar,
        "subscribers": int(stats.get("subscriberCount", 0)),
        "hiddenSubscriberCount": bool(stats.get("hiddenSubscriberCount", False)),
        "views": int(stats.get("viewCount", 0)),
        "videos": int(stats.get("videoCount", 0)),
    }


def load_history() -> dict:
    if not HISTORY_FILE.exists():
        return {"isDemo": False, "updatedAt": "", "channels": {}}
    with HISTORY_FILE.open("r", encoding="utf-8") as f:
        data = json.load(f)
    # If existing file was demo data, reset it cleanly when real fetch runs
    if data.get("isDemo"):
        return {"isDemo": False, "updatedAt": "", "channels": {}}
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

    history = load_history()
    history["isDemo"] = False
    history["updatedAt"] = updated_iso
    history.setdefault("channels", {})

    succeeded = 0
    for cfg in channels_cfg:
        key = cfg.get("id") or cfg.get("handle") or cfg.get("channelId")
        try:
            info = fetch_channel_stats(
                api_key=api_key,
                handle=cfg.get("handle", ""),
                channel_id=cfg.get("channelId", ""),
            )
        except Exception as exc:
            print(f"[WARN] ดึงข้อมูลช่อง {key} ไม่สำเร็จ: {exc}", file=sys.stderr)
            continue

        succeeded += 1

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
        # Update latest metadata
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

        # Replace today's entry if already fetched today, else append
        replaced = False
        for idx, row in enumerate(daily):
            if row.get("date") == today_str:
                daily[idx] = record
                replaced = True
                break
        if not replaced:
            daily.append(record)

        # Keep sorted chronologically
        daily.sort(key=lambda r: r["date"])
        print(
            f"[OK] {info['title']} ({today_str}): "
            f"{info['subscribers']:,} subs | {info['views']:,} views | {info['videos']:,} videos"
        )

    if succeeded == 0:
        print("ERROR: ดึงข้อมูลไม่สำเร็จสักช่อง ยกเลิกการบันทึกไฟล์", file=sys.stderr)
        return 1

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    with HISTORY_FILE.open("w", encoding="utf-8") as f:
        json.dump(history, f, ensure_ascii=False, indent=2)

    print(f"Saved history to {HISTORY_FILE}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
