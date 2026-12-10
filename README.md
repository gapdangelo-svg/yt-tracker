# YT Tracker — เว็บแอป PWA ติดตามยอดวิว & ผู้ติดตาม YouTube

เว็บแอปสำหรับดูผ่านมือถือ (กดเพิ่มลงหน้าจอโฮมได้เหมือนแอปจริง) ที่ดึงข้อมูลจาก **YouTube Data API v3** อัตโนมัติทุกวันผ่าน **GitHub Actions** และเปิดดูออนไลน์ฟรีผ่าน **GitHub Pages**

---

## วิธีเอาขึ้นออนไลน์ฟรี (ใช้เวลา ~5 นาที)

### 1. ตั้งค่าช่องที่ต้องการติดตาม
เปิดไฟล์ `channels.json` แล้วแก้ `"handle"` เป็น `@handle` ของช่อง YouTube คุณ (ใส่เพิ่มได้หลายช่อง)

```json
{
  "channels": [
    {
      "id": "my_channel",
      "label": "ช่องของฉัน",
      "handle": "@YourChannelHandle",
      "channelId": ""
    }
  ]
}
```

### 2. อัปโหลดโฟลเดอร์นี้ขึ้น GitHub
1. สมัคร/ล็อกอิน [GitHub](https://github.com/) แล้วสร้าง Repository ใหม่ (เช่น `yt-tracker`)
2. อัปโหลดไฟล์ทั้งหมดในโฟลเดอร์นี้ขึ้นไป (หรือ `git push`)

### 3. ใส่ YouTube API Key ใน GitHub Secrets (ปลอดภัย ไม่หลุดไปหน้าเว็บ)
1. เข้า Repository ของคุณ → **Settings → Secrets and variables → Actions**
2. กด **New repository secret**
   - Name: `YOUTUBE_API_KEY`
   - Secret: วาง API Key ที่ได้จาก Google Cloud Console (เปิดใช้ **YouTube Data API v3** แล้ว)
3. กด **Add secret**

### 4. เปิด GitHub Pages ให้ดูผ่านมือถือได้
1. ไปที่ **Settings → Pages**
2. ตรง **Build and deployment → Source** เลือก **Deploy from a branch**
3. เลือก Branch `main` โฟลเดอร์ `/ (root)` → กด **Save**
4. รอประมาณ 1 นาที จะได้ลิงก์ เช่น `https://<username>.github.io/yt-tracker/`

### 5. สั่งรันดึงข้อมูลครั้งแรกทันที
1. ไปที่แท็บ **Actions → Daily YouTube Stats Fetch**
2. กด **Run workflow**
3. หลังจากนี้ระบบจะรันเก็บข้อมูลอัตโนมัติทุกวันเวลา **08:00 น. (เวลาไทย)** (แก้เวลาได้ใน `.github/workflows/daily-fetch.yml`)

---

## วิธีติดตั้งลงหน้าจอมือถือเหมือนแอปจริง
- **iPhone (Safari):** เปิดลิงก์เว็บ → แตะปุ่ม **แชร์ (Share)** ด้านล่าง → เลือก **เพิ่มไปยังหน้าจอโฮม (Add to Home Screen)**
- **Android (Chrome):** เปิดลิงก์เว็บ → กดปุ่ม **ติดตั้ง (Install)** ที่ขึ้นในหน้าเว็บ หรือเมนู `⋮` → **ติดตั้งแอป**

---

## รันทดสอบในเครื่อง (Local)
```powershell
# ทดสอบดึงข้อมูลจริงด้วย API Key
$env:YOUTUBE_API_KEY="ใส่_API_KEY_ของคุณ"
python scripts/fetch_youtube.py

# เปิดเว็บแอปดูในเครื่อง
python -m http.server 8080
# แล้วเปิด http://localhost:8080
```
