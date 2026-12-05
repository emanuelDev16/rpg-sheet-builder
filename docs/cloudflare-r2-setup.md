# Cloudflare R2 — battlemap storage ($0/month)

GridSheet only stores a battlemap **URL** (`VttScene.backgroundUrl`, `https://` only, ≤ 2048 chars). Images live in a public R2 bucket. The R2 free tier (10 GB storage, 1M writes, 10M reads per month, **no egress fees**) covers a typical table at $0/month.

## 1. Create the bucket
1. Cloudflare dashboard → **R2 Object Storage** → enable R2 (requires a payment method on file; nothing is charged within the free tier).
2. **Create bucket** → name e.g. `gridsheet-maps`, location *Automatic*, storage class **Standard** (Infrequent Access has retrieval fees).

## 2. Public URL
- Bucket → **Settings → Public access**:
  - Quick test: enable the **R2.dev subdomain** (`https://pub-<hash>.r2.dev`). It is rate-limited; do not use it for live sessions.
  - Recommended: **Custom Domain** (e.g. `maps.example.com`, domain must be on Cloudflare). This enables caching and is free.

## 3. CORS
Bucket → **Settings → CORS policy**, adjust origins to your deployments:

```json
[
  {
    "AllowedOrigins": ["https://<user>.github.io", "http://localhost:5173"],
    "AllowedMethods": ["GET", "HEAD"],
    "AllowedHeaders": ["*"],
    "MaxAgeSeconds": 86400
  }
]
```

Read-only (`GET`/`HEAD`) is enough: maps are uploaded by the GM via the dashboard or `wrangler`, never from the browser.

## 4. Upload maps
- Dashboard: bucket → **Upload**, or CLI: `npx wrangler r2 object put gridsheet-maps/crypt.webp --file ./crypt.webp --remote`.
- Prefer **WebP**, ≤ 4096 px per side and ≤ 5 MB, so players load fast.

## 5. Use in GridSheet
Paste `https://maps.example.com/crypt.webp` as the scene background. `sanitizeVttBackgroundUrl` rejects non-`https` schemes; nothing else is required.

## Safety
- Fog of War is a visual layer only: players' browsers still download the full image, so never rely on fog to hide a map. Upload secret maps only when revealed.
- Never put R2 access keys in the web app or `.env` files shipped to the client; only public read URLs.
- Unguessable object names (e.g. `crypt-7f3a9c.webp`) keep unrevealed maps private enough; R2 public buckets are not listable.
- Set a billing alert under **Manage account → Notifications** to stay at $0.
