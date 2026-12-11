# Deploying Tracksnare

Tracksnare is a static site (`dist/`) plus one serverless function (`functions/api/[[path]].ts`) that proxies the sources needing a token. Both run for free on **Cloudflare Pages**. The function also caches the proxied answers at Cloudflare's edge, so they are shared by all visitors.

You do not need to buy a domain: you can serve it from a **subdomain of a domain you already own**, for example `tracksnare.yourdomain.com`. It is also always reachable at its free `*.pages.dev` address.

## 1. Create the Pages project

1. Push the repository to GitHub.
2. In the [Cloudflare dashboard](https://dash.cloudflare.com), go to **Workers & Pages → Create → Pages → Connect to Git** and pick the repository.
3. Build settings:

   | Setting | Value |
   |---|---|
   | Framework preset | None (or Vite) |
   | Build command | `npm run build` |
   | Build output directory | `dist` |
   | Root directory | *(empty)* |

   The `functions/` folder is picked up automatically: it serves `/api/*`.

   The build needs Node 20.19+ or 22.12+ (Vite 8). If it fails on the Node version, set the `NODE_VERSION` variable (for example `22`) in the project's settings.
4. Click **Save and Deploy**. The site is now live at `https://<project>.pages.dev`.

## 2. Add the secrets

In the project, go to **Settings → Variables and Secrets**. Add these as **Secrets** (encrypted), for *Production* (and *Preview* if you use preview deployments):

| Name | Needed for |
|---|---|
| `GENIUS_TOKEN` | Genius credits and featurings (recommended) |
| `DISCOGS_TOKEN` | Discogs credits (optional; Discogs is off in the code by default) |

Redeploy after adding them: **Deployments → … → Retry deployment**. To check, open `https://<your site>/api/status`: it says which ones are configured (`true`/`false`), never their values.

Never commit `.env`. It is in `.gitignore`.

## 3. Shared searches (KV)

Finished searches are shared between visitors through a Cloudflare KV namespace (free: 100,000 reads and 1,000 writes a day). Without it the site works as before, only without the *Recently searched* list and shared results.

1. **Workers & Pages → KV → Create namespace**, name it e.g. `tracksnare-shared`.
2. In the Pages project: **Settings → Bindings → Add → KV namespace**. Variable name: `SHARED` (exactly), namespace: the one you created. Add it for *Production* (and *Preview* if you use it).
3. Redeploy. To check, open `https://<your site>/api/shared/recent`: it answers `{"artists":[]}` (a 503 means the binding is missing).

Writes per upload: a shared search that is kept costs 4 (the search, its summary, the recent list and the uploader's daily count); one that is refused or not better than the one kept costs 1 (the daily count). Opening the recent list may write it once more while old cards are recounted, and the first upload of each day writes the day's key for the uploaders' addresses. So the free plan holds roughly 250 kept uploads a day; past that, uploads fail silently and searching still works. Each upload also asks MusicBrainz and Apple Music to check a sample of its songs (`server/verify.ts`). Each shared search is deleted 90 days after the search it holds was made, so the 1 GB of free space does not fill up; popular artists are renewed by new searches. In development (`bun run dev`) shared searches live in memory and are lost when the server restarts.

## 4. Use a subdomain of your own domain

In the project, go to **Custom domains → Set up a custom domain** and enter the subdomain, for example `tracksnare.yourdomain.com`.

- **If your domain's DNS is on Cloudflare,** the record is created for you. Confirm and wait a few minutes for the certificate.
- **If your DNS is somewhere else** (your registrar or hosting), add this record there, then come back to Cloudflare and verify:

  | Type | Name | Target |
  |---|---|---|
  | `CNAME` | `tracksnare` (the subdomain part) | `<project>.pages.dev` |

  A subdomain works with a plain CNAME. Only the bare root domain (`yourdomain.com`) would require moving the DNS to Cloudflare.

HTTPS is provided automatically.

## 5. Updates

Every push to `main` deploys a new version. Pull requests get their own preview URL.

## Checklist before going public

- [ ] `/api/status` shows the keys you expect.
- [ ] A search works end to end (search an artist, open it, export a playlist).
- [ ] The footer links work: `/#/legal`, `/#/licencias` (needs `third-party-licenses.json` in `dist/`, made by `npm run build`) and `/#/fotos`.
- [ ] Artist photos show with their author and license on an artist page.
- [ ] `public/_headers` was deployed (check the response headers of the home page).
- [ ] The proxy refuses other sites: a request to `/api/...` from another origin gets 403 (only `/api/status` answers everyone).
- [ ] Shared searches work: `/api/shared/recent` answers, and after a search finishes the artist appears there (the list is cached for a minute).
- [ ] MusicBrainz goes through the proxy: in the browser's network panel, a search asks `/api/musicbrainz/...`, and repeating it from another browser shows `x-tracksnare-cache: hit`.
- [ ] If Discogs is on, its notice is in the footer and its data shows "Data provided by Discogs".
- [ ] The user agent in `server/proxy.ts` points to your repository, so API providers can reach you.
