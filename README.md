# Creative Dev Hub Sync

เชื่อม GitHub repository กับ Notion Creative Dev Hub โดยใช้ GitHub Actions

## ความสามารถ

- Sync GitHub Issues ไปยัง Notion database **🐙 GitHub Tracker**
- Sync Pull Requests พร้อมสถานะ Draft / Open / Merged / Closed
- Sync commits ล่าสุดไปยัง **📝 Dev Log**
- Upsert ด้วย URL (Issues/PRs) และ commit SHA (Dev Log) เพื่อป้องกันรายการซ้ำ
- ทำงานอัตโนมัติทุก 30 นาที และสั่งทำงานเองได้จาก Actions

## ตั้งค่า Notion

1. สร้าง Notion integration ที่ https://www.notion.so/profile/integrations
2. คัดลอก Internal Integration Secret
3. เปิดหน้า **Creative Dev Hub** แล้ว Share ให้ integration นี้ โดยให้สิทธิ์ Can edit
4. ตรวจสอบว่า integration เข้าถึงฐานข้อมูล GitHub Tracker และ Dev Log ได้

Data source IDs ของ workspace ที่เตรียมไว้แล้ว:

- GitHub Tracker: `4329b1ed-84e4-81a0-9cfd-000b7d75c477`
- Dev Log: `4329b1ed-84e4-810a-bc13-000bafe7ecbc`

## ตั้งค่า GitHub Actions Secrets

ไปที่ Repository → Settings → Secrets and variables → Actions → New repository secret

เพิ่ม secret:

- `NOTION_TOKEN` = Internal Integration Secret จาก Notion

Workflow ใช้ `GITHUB_TOKEN` ที่ GitHub สร้างให้อัตโนมัติ ไม่ต้องสร้าง PAT เพิ่ม

## เริ่ม Sync

1. ไปที่แท็บ Actions
2. เลือก **Sync GitHub to Notion**
3. กด **Run workflow**
4. เปิด run ล่าสุดเพื่อตรวจสอบ log

ระบบจะทำงานตามตารางทุก 30 นาทีหลังตั้งค่า secret สำเร็จ

## Local run

ต้องใช้ Node.js 20 ขึ้นไป

```bash
NOTION_TOKEN=secret_xxx GITHUB_REPOSITORY=nongmaxkrubbb/creative-dev-hub-sync node scripts/sync.mjs
```

## ข้อจำกัด / ความปลอดภัย

- ไม่เก็บ Notion token หรือ GitHub token ไว้ใน source code
- GitHub Actions ใช้สิทธิ์อ่าน repository, issues, pull requests และ commits เท่านั้น
- ระบบไม่แก้ไขหรือปิด Issue/PR ใน GitHub
- การเชื่อม Project relation ใน Notion ยังไม่ทำอัตโนมัติ เพราะต้องกำหนด mapping ระหว่าง repository กับ Project page ก่อน
- ครั้งแรกที่รันจะนำรายการล่าสุดที่ API ส่งกลับ (สูงสุด 100 Issues, 100 PRs และ 30 commits) เข้า Notion
