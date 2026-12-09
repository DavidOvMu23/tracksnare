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
4. Click **Save and Deploy**. The site is now live at `https://<project>.pages.dev`.

## 2. Add the secrets

In the project, go to **Settings → Variables and Secrets**. Add these as **Secrets** (encrypted), for *Production* (and *Preview* if you use preview deployments):

| Name | Needed for |
|---|---|
| `GENIUS_TOKEN` | Genius credits and featurings (recommended) |
| `DISCOGS_TOKEN` | Discogs credits (optional; Discogs is off in the code by default) |

Redeploy after adding them: **Deployments → … → Retry deployment**. To check, open `https://<your site>/api/status`: it says which ones are configured (`true`/`false`), never their values.

Never commit `.env`. It is in `.gitignore`.

## 3. Use a subdomain of your own domain

In the project, go to **Custom domains → Set up a custom domain** and enter the subdomain, for example `tracksnare.yourdomain.com`.

- **If your domain's DNS is on Cloudflare,** the record is created for you. Confirm and wait a few minutes for the certificate.
- **If your DNS is somewhere else** (your registrar or hosting), add this record there, then come back to Cloudflare and verify:

  | Type | Name | Target |
  |---|---|---|
  | `CNAME` | `tracksnare` (the subdomain part) | `<project>.pages.dev` |

  A subdomain works with a plain CNAME. Only the bare root domain (`yourdomain.com`) would require moving the DNS to Cloudflare.

HTTPS is provided automatically.

## 4. Updates

Every push to `main` deploys a new version. Pull requests get their own preview URL.

## Checklist before going public

- [ ] `/api/status` shows the keys you expect.
- [ ] A search works end to end (search an artist, open it, export a playlist).
- [ ] The footer links work: `/#/legal`, `/#/licencias` (needs `third-party-licenses.json` in `dist/`, made by `npm run build`) and `/#/fotos`.
- [ ] Artist photos show with their author and license on an artist page.
- [ ] `public/_headers` was deployed (check the response headers of the home page).
- [ ] The proxy refuses other sites: a request to `/api/...` from another origin gets 403 (only `/api/status` answers everyone).
- [ ] If Discogs is on, its notice is in the footer and its data shows "Data provided by Discogs".
- [ ] The user agent in `server/proxy.ts` points to your repository, so API providers can reach you.
