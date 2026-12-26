# Browser preview

A hosted copy of openVaim's lobby and rounds, rebuilt on every push to `main` by
[`.github/workflows/preview.yml`](../.github/workflows/preview.yml) and deployed to GitHub Pages. Testers open a
link: no installer, no launcher, no account. Rounds run on the web 3D engine (the same one
`Start openVaim in Browser.bat` uses), so check UI, drills and content here. It is not the native Windows build
and its frame rate is not a benchmark.

## What the preview is

- The lobby page of the local server (`/aim`), with the openVaim theme and UI scripts built in
- The static game files from `base/` and `app/site/`, minus the extra skins (`app/site/aim-viewmodel`, about
  1.1 GB), the map files of maps not in the folder (their cover art stays), and the game's own workshop list
  (the lobby gets the local one); the stock weapons, gun buddies, studio files and lobby profile files stay
- 4 bundled maps by default (`ascent,bonsai,triad,juliett`, about 330 MB of map files) with 87 drills in the
  lobby (77 added scenarios and the stock drills); the build writes drill plans for all 226 scenes (171 added,
  55 stock) for the lobby's flat map. The whole site is about 800 MB, under the 1 GB GitHub Pages limit.
- `preview/preview.js`: answers what `app/main.js` answers on a local install, from browser storage
  (`localStorage`, key `ov-preview-v1:`): round tweaks, bot picks, default smokes, enemy ranks, AIM RUSH bots,
  drill rename, the offline account / ranking / polls replies, the Community Workshop cards (baked at build
  time), and the scene requests with the same changes `main.js` makes (default smokes, bot picks, enemy rank,
  shuffle, round tweaks). The lobby's drill options therefore work as in the app; they stay in that browser.
- `/sw.js`: the service worker that keeps map files in the browser cache (Cache Storage
  `openvaim-maps-<version>`). The lobby loads first, then the first drill on a map downloads that map (72 to
  88 MB) once; later visits and drills on that map load it from disk. The cache name changes when a map file
  changes, so a new map is downloaded after such a push.

## Limits

- GitHub Pages must serve the site at the root of its host: the game uses absolute paths (`/aim`,
  `/next/js/…`, `/prod-api/…`), so a project site at `https://<user>.github.io/<repo>/` does not work. Use a
  custom domain (Settings → Pages → Custom domain) or a `<user>.github.io` repository.
- The Pages folder holds 4 maps; all 15 maps need the map bucket below.
- No sign-in, no uploads, stock weapons only (no extra skins). Settings, tweaks, picks, ranks and names stay in
  the browser that made them.
- The build reads the workshop list from the workshop server while it runs, as the app does.

## Build and try it locally

```bash
node scripts/build-preview.mjs          # writes preview-dist/ (4 maps; --maps all for every map)
node scripts/serve-preview.mjs          # http://localhost:3000/ opens /aim/
```

- `node scripts/build-preview.mjs --out <dir>` writes another folder directly inside the repository.
- `--maps ascent,bonsai,triad,juliett` picks the maps kept in the folder (`--maps all` keeps every map).
- `--map-base https://maps.example.com` sets the map host: every map stays in the lobby and the maps not in
  the folder load from `<map-base>/<file>`.
- `PREVIEW_LOG=1 node scripts/serve-preview.mjs` prints every request; `--dir` and `--port` pick the folder and
  port.
- No `npm ci` is needed: `scripts/preview-server.cjs` starts the real local server (`app/main.js`) in plain Node
  with a small Electron stand-in and a temporary profile, and the build takes the lobby page, the workshop list
  and the community cards from it. The browser-only modules come from `scripts/preview-shim.js` plus the app
  modules it bundles (`drill-shuffle`, `drill-tweaks`, `enemy-rank`, `aim-rush-room`, `bot-picks`,
  `default-smokes`, `community-feed`).

## Dev camera and frozen clock

For browser checks and previews, the URL can place the camera and hold the round clock still:
`/aim?pw=<code>&devpos=x,y,z&devyaw=deg&devpitch=deg&devtime=sec`, for example
`/aim?pw=<code>&devpos=48.2,6.75,-64&devyaw=300&devpitch=-6&devtime=30`. The same parameters work in browser
mode. Details: [dev-view.md](dev-view.md).

## Deploy on GitHub Pages

1. Push to `main` (or run the Preview workflow by hand). It builds `_site`, uploads the map bucket when one is
   set, and deploys with `actions/deploy-pages`.
2. One time: repository **Settings → Pages → Build and deployment → Source: GitHub Actions**. The repository
   must be public, or the plan must allow Pages on private repositories.
3. One time: **Settings → Pages → Custom domain** (for example `preview.example.com`, DNS `CNAME` to
   `<user>.github.io`), then wait for the certificate and tick **Enforce HTTPS**. A repository named
   `<user>.github.io` serves at the root without a custom domain.
4. The workflow deploys to the `github-pages` environment. If the account or repository rules protect it, allow
   the `main` branch there.

## All maps: object storage (Cloudflare R2)

The Pages folder keeps 4 maps. To list all 15 maps in the lobby, put the map files in a public bucket and set:

| Kind | Name | Value |
| --- | --- | --- |
| Variable | `PREVIEW_MAP_BASE` | Public URL of the bucket root, for example `https://maps.example.com` (no trailing slash) |
| Variable | `PREVIEW_R2_BUCKET` | Bucket name; the workflow uploads the map files into it |
| Secret | `R2_ACCOUNT_ID` | Cloudflare account ID (the S3 endpoint is `https://<id>.r2.cloudflarestorage.com`) |
| Secret | `R2_ACCESS_KEY_ID` | R2 API token access key ID (Object Read & Write on the bucket) |
| Secret | `R2_SECRET_ACCESS_KEY` | R2 API token secret access key |
| Variable (optional) | `PREVIEW_MAPS` | Maps kept in the Pages folder; default `ascent,bonsai,triad,juliett` |

Variables and secrets: **Settings → Secrets and variables → Actions**. In Cloudflare:

1. **R2 Object storage → Create bucket** (for example `openvaim-maps`).
2. Bucket **Settings → Public access**: connect a **Custom Domain** (for example `maps.example.com`; recommended)
   or enable the `pub-…r2.dev` **Public Development URL** (fine for testing). The S3 API endpoint is never public.
3. Bucket **Settings → CORS Policy → Add CORS policy**, JSON tab: allow the Pages origin, or `*`:

   ```json
   [
     {
       "AllowedOrigins": ["https://preview.example.com"],
       "AllowedMethods": ["GET", "HEAD"],
       "AllowedHeaders": ["*"],
       "ExposeHeaders": ["Content-Length", "ETag"],
       "MaxAgeSeconds": 86400
     }
   ]
   ```

4. **R2 → Manage R2 API Tokens → Create API token** (Object Read & Write, restricted to the bucket): put the
   Access Key ID and Secret Access Key in the two secrets above.

On the next push to `main` the workflow uploads `base/aim-maps` and `app/site/aim-maps` into the bucket root
(flat: `/aim-maps/<file>` is fetched as `<PREVIEW_MAP_BASE>/<file>`; base holds some maps' files, the site the
others) and builds with `--map-base <PREVIEW_MAP_BASE>`. The service worker caches those files the same way.

Without `PREVIEW_MAP_BASE` the workflow builds the trimmed preview (the lobby lists the bundled maps only); no
bucket or R2 secrets are needed.

Another S3-compatible storage works too: change the `endpoint` line of the upload step in
`.github/workflows/preview.yml` to that provider's S3 endpoint and put its keys in the two R2 secrets.
