# SOMOY REPORT (www.somoyreport.com) — Deployment Guide

## 1. Environment Variables
Set the following environment variables in your hosting panel or `.env`:
- `NODE_ENV=production`
- `APP_URL=https://www.somoyreport.com`
- `PORT=3000` (on cPanel Passenger, leave `PORT` managed by Passenger unless instructed otherwise)
- `GEMINI_API_KEY=<your-gemini-api-key>` (optional; only needed for AI News Desk tools in `/admin`)

## 2. Firebase Domain Authorization (Required for Google Sign-In & `/admin`)
1. Open **Firebase Console** → project `gen-lang-client-0628912980`.
2. Go to **Authentication → Settings → Authorized domains**.
3. Add both `www.somoyreport.com` and `somoyreport.com`.

## 3. Deploying on cPanel / WebrServer (`premium11.webrserver.com`)
1. Log in to **cPanel** on `premium11.webrserver.com`.
2. Open **File Manager**, create a folder (e.g., `somoyreport`), upload the exported ZIP, and click **Extract**.
3. Open **Setup Node.js App** in cPanel → click **Create Application**:
   - **Node.js version**: `20` or `22`
   - **Application mode**: `Production`
   - **Application root**: `somoyreport` (the folder where you extracted the ZIP)
   - **Application URL**: `www.somoyreport.com`
   - **Application startup file**: `app.cjs`
   - **Environment variables**: add `NODE_ENV=production`, `APP_URL=https://www.somoyreport.com`, and optionally `GEMINI_API_KEY`
4. Click **Create**, then click **Run NPM Install**.
5. Run `npm run build` via cPanel **Terminal** inside your application directory (or via **Run JS Script** / SSH) so `dist/` and `dist/server.cjs` are generated.
6. Click **Restart** in **Setup Node.js App**.
7. Verify SSL (**SSL/TLS Status → Run AutoSSL**) is active for `www.somoyreport.com` and `somoyreport.com`, and visit `https://www.somoyreport.com/api/health`.

## 4. Deploying via Google Cloud Run / Docker / VPS
### Docker
```bash
docker build -t somoyreport .
docker run -d -p 3000:3000 -e APP_URL=https://www.somoyreport.com --name somoyreport somoyreport
```

### VPS Node.js 20+
```bash
npm install
npm run build
NODE_ENV=production APP_URL=https://www.somoyreport.com PORT=3000 node app.cjs
```
