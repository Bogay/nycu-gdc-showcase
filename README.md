# NYCU GDC 期末 Showcase

NYCU GDC 期末成果展示網站。

## 🌐 網站網址

**https://showcase.nycu-gdc.org/**

## 架構

- 靜態頁面放在 `public/`
- Cloudflare Worker（`worker/src/index.js`）處理 API 請求（如作品瀏覽次數統計）
- 瀏覽次數儲存於 Cloudflare KV（`VIEWS_KV`）
- 透過 [Wrangler](https://developers.cloudflare.com/workers/wrangler/) 部署
- 2026 冬季展放在 `public/2026-winter/`，網址是 `/2026-winter/`，次數存在另外的 `WINTER_VIEWS`。換內容和部署的步驟寫在 [docs/2026-winter.md](docs/2026-winter.md)

## 開發

需先安裝 Wrangler CLI：

```bash
npm install -g wrangler
wrangler login
```

本機啟動開發伺服器：

```bash
wrangler dev
```

## 部署

合併或推送到 `main` 後，GitHub Actions 會自動部署（`.github/workflows/deploy.yml`）。要手動重跑，到 Actions 的 Deploy 按 **Run workflow**。

repo 需要兩個 Actions secrets：`CLOUDFLARE_API_TOKEN` 和 `CLOUDFLARE_ACCOUNT_ID`。

也可以在自己的電腦部署：

```bash
wrangler deploy
```
