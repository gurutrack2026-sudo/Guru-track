# Identicard — Student ID Card Management System

**Identicard** is a full-stack, role-based Student ID Card management web application built for schools, featuring **HOLLY FAITH ENG PRI SCH BHARADI** as the pre-seeded demo school.

- **Frontend:** React + Vite + Tailwind CSS (deployable to **Vercel**)
- **Backend:** Node.js + Express (deployable to **Render**)
- **Database:** MongoDB Atlas (Mongoose + GridFS)
- **Photo Storage:** Cloudflare R2 private bucket (with short-lived signed URLs) when configured, or persistent **MongoDB GridFS** automatically when R2 credentials are not set.
- **Background Removal:** Browser-side ONNX segmentation (`@imgly/background-removal`) with clean white compositing by default, plus optional server-side `remove.bg` API integration (`REMOVE_BG_API_KEY`).

---

## 1. Local Development Setup

### Prerequisites
- Node.js 20+
- MongoDB Atlas cluster (or local MongoDB 7+/8+)

### Install Dependencies
```bash
npm --prefix server install
npm --prefix client install
```

### Configure Environment Variables
1. Copy `server/.env.example` to `server/.env` and fill in your values:
   - `MONGODB_URI` — MongoDB Atlas connection string
   - `JWT_SECRET` — Strong random secret (min 32 characters)
   - `FILE_SIGNING_SECRET` — Strong random secret for signed GridFS file URLs
   - `FRONTEND_URL` — Comma-separated allowed origins (e.g. `http://localhost:5173,https://your-app.vercel.app`)
   - `SUPER_ADMIN_EMAIL` & `SUPER_ADMIN_PASSWORD` — Initial Super Admin bootstrap credentials
   - `DEMO_SEED_PASSWORD` — Password assigned to all seeded demo accounts (never hardcode a shared default password in production)
2. Copy `client/.env.example` to `client/.env`:
   - `VITE_API_URL=http://localhost:5000`

### Seed Demo Data
Seeds:
- **1 Super Admin** (`superadmin@identicard.demo`)
- **1 Demo School:** `HOLLY FAITH ENG PRI SCH BHARADI` (`HFEPSB`)
- **1 Principal** (`principal@hollyfaith.demo`)
- **1 Clerk** (`clerk@hollyfaith.demo`)
- **10 Class Teachers** (`teacher.std1@hollyfaith.demo` … `teacher.std10@hollyfaith.demo`, one per Standard 1–10)
- **10 Classes** (`Standard 1` through `Standard 10`), **3 Built-in ID Card Templates**, and **20 Fictional Sample Students** (`HF-1001` through `HF-1020`, with `HF-1020` intentionally missing a photo so incomplete-card checks can be demonstrated).

```bash
npm --prefix server run seed
```
*(In `NODE_ENV=production`, seeding is disabled unless `ALLOW_DEMO_SEED=true` and `DEMO_SEED_PASSWORD` are explicitly set.)*

### Run Locally
```bash
# Terminal 1 — Backend API (http://localhost:5000)
npm --prefix server run dev

# Terminal 2 — Frontend (http://localhost:5173)
npm --prefix client run dev
```

---

## 2. Demo Login Accounts

All seeded demo accounts use the password you configured in `DEMO_SEED_PASSWORD` in `server/.env` (and `SUPER_ADMIN_PASSWORD` for the Super Admin).

| Role | Email | Access Scope |
|---|---|---|
| **Super Admin** | `superadmin@identicard.demo` | Manage schools and authorize/invite Principals |
| **Principal** | `principal@hollyfaith.demo` | Full management for Holly Faith school, staff, templates, PDFs, ZIP backups, settings |
| **Clerk** | `clerk@hollyfaith.demo` | Student records, bulk import, classes, templates, printing/PDFs |
| **Class Teacher (Std 1)** | `teacher.std1@hollyfaith.demo` | Only `Standard 1 (A)` students, import, and PDFs |
| **Class Teachers (Std 2–10)** | `teacher.std2@hollyfaith.demo` … `teacher.std10@hollyfaith.demo` | Restricted strictly to their assigned Standard & Division |

> **Password Reset in Demo Mode:** If `SMTP_HOST` / `SMTP_USER` / `SMTP_PASS` are not set and `ALLOW_DEMO_RESET_LINK=true`, the Forgot Password page generates and displays a clearly labeled **demo-only reset link** directly in the UI. Set `ALLOW_DEMO_RESET_LINK=false` in production once SMTP is configured.

---

## 3. MongoDB Atlas Setup

1. Create a free M0 (or dedicated) cluster in **MongoDB Atlas**.
2. Go to **Database Access** → **Add New Database User** → choose **Password** authentication, grant `readWrite` (or `atlasAdmin`) on the `identicard` database.
3. Go to **Network Access** → **Add IP Address**:
   - For local dev: add your current IP.
   - For Render deployment: add Render's outbound IPs or `0.0.0.0/0` (protected by strong DB username/password & TLS).
4. Copy the driver connection string (`mongodb+srv://...`) into `MONGODB_URI`.

---

## 4. Photo Storage: GridFS (Demo Default) vs Cloudflare R2 (Production)

- **Default Demo Mode (MongoDB GridFS):** When `R2_*` environment variables are empty, Identicard automatically stores student photos, school logos, and template backgrounds in MongoDB **GridFS** (`identicard_files` bucket) and serves them via short-lived HMAC-signed URLs (`/api/files/...`). No files are saved to Render's ephemeral local filesystem.
- **Cloudflare R2 Private Bucket:** To switch to Cloudflare R2 later without changing application code:
  1. Create a **private** R2 bucket in the Cloudflare dashboard (do not enable public bucket access).
  2. Create an R2 API Token with **Object Read & Write** permissions scoped to that bucket.
  3. Set these backend environment variables in Render:
     - `R2_ACCOUNT_ID`
     - `R2_ACCESS_KEY_ID`
     - `R2_SECRET_ACCESS_KEY`
     - `R2_BUCKET_NAME`
     - `R2_ENDPOINT` (optional, defaults to `https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com`)
  4. Identicard will automatically store new objects in R2 and serve short-lived S3 presigned URLs (300 seconds).

---

## 5. Background Removal Setup

- **Browser-side AI (Default, No Paid Key Required):** The Passport Photo Studio uses `@imgly/background-removal` directly in the browser to segment the student foreground onto a clean white (`#FFFFFF`) background without altering facial features, hair, or clothing. The original cropped photo and processed photo are stored separately so staff can revert or retake anytime.
- **Optional External API (`remove.bg`):** If you want server-side background removal in addition to the browser model, set `REMOVE_BG_API_KEY` in `server/.env` (Render). Never expose `REMOVE_BG_API_KEY` in `client/.env` or `VITE_*` variables.

---

## 6. Deployment Guide (Render + Vercel)

### Deploy Backend to Render
1. Create a **New Web Service** on Render pointing to your repository.
2. **Root Directory:** `server`
3. **Build Command:** `npm install`
4. **Start Command:** `npm start`
5. **Health Check Path:** `/api/health`
6. Add Render Environment Variables:
   - `NODE_ENV=production`
   - `PORT=5000` (Render also injects `PORT` automatically; server binds to `0.0.0.0` & `process.env.PORT`)
   - `FRONTEND_URL=https://your-vercel-app.vercel.app`
   - `MONGODB_URI=...`
   - `JWT_SECRET=...`
   - `FILE_SIGNING_SECRET=...`
   - `SUPER_ADMIN_EMAIL=...`
   - `SUPER_ADMIN_PASSWORD=...`
   - Optional: `R2_*`, `REMOVE_BG_API_KEY`, `SMTP_*`
   - For demo seeding only (remove after seeding if desired): `ALLOW_DEMO_SEED=true`, `DEMO_SEED_PASSWORD=...`, `ALLOW_DEMO_RESET_LINK=true`

### Deploy Frontend to Vercel
1. Import the repository in Vercel.
2. **Root Directory:** `client`
3. **Framework Preset:** Vite (`npm run build`, output directory `dist`)
4. **Environment Variable:**
   - `VITE_API_URL=https://your-render-api.onrender.com`
5. `client/vercel.json` is already included for SPA route rewrites (`/accept-invite`, `/reset-password`, etc.).

---

## 7. Verification Tests

Run the automated end-to-end backend test suite (requires local `mongod` installed, e.g. MongoDB Server 8.3):
```bash
npm --prefix server test
```
Run the frontend production build check:
```bash
npm --prefix client run build
```
