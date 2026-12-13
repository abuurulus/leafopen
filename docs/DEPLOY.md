# Deploy LeafOpen

LeafOpen ships as a **static PWA** and an **Android WebView APK**. There is no backend, no API
key, no inference cost and no sleeping server.

## 1. Render (static blueprint)

The repository contains [`render.yaml`](../render.yaml) and the equivalent
[`public/_headers`](../public/_headers) / [`public/_redirects`](../public/_redirects).

1. Push the repository to `https://github.com/abuurulus/leafopen`.
2. Open [Render Dashboard](https://dashboard.render.com/) → **New** → **Blueprint**.
3. Connect the GitHub repository and select the `main` branch.
4. Render reads `render.yaml`, runs `npm ci && npm run build`, and publishes `dist/`.
5. Open the generated `https://leafopen.onrender.com` URL (or the name you chose).

The blueprint sets:

- SPA fallback to `/index.html` (React Router routes work on refresh),
- `Cross-Origin-Opener-Policy: same-origin` and
  `Cross-Origin-Embedder-Policy: require-corp` for WASM threads,
- immutable caching for `/models/*`, `/ort/*`, `/assets/*`,
- `no-cache` for `sw.js` and `index.html`,
- camera permission for self, no geolocation or microphone.

Static sites do not cold-start or sleep. Normal Render static-site bandwidth/build limits still
apply; check the current Render pricing page before heavy use.

### Manual static site (if you prefer the dashboard)

| Setting | Value |
| --- | --- |
| Service type | Static Site |
| Build command | `npm ci && npm run build` |
| Publish directory | `dist` |
| Node version | 24 (Capacitor CLI requires ≥24) |
| Rewrite | `/*` → `/index.html` |

Add the headers from `render.yaml` under **Settings → Headers** if you do not use the
Blueprint. The app will fall back to single-thread WASM if the COOP/COEP headers are missing,
but the first load is slower.

### Custom domain

Render → service → **Settings → Custom Domains** → add `leafopen.yourdomain.com` → create the
shown CNAME at your DNS provider. HTTPS is automatic. PWA install and camera access require
HTTPS (localhost is the only exception).

## 2. Android APK

Every push to `main` runs [`.github/workflows/android.yml`](../.github/workflows/android.yml):

1. build the web bundle,
2. `npx cap sync android`,
3. `./gradlew assembleDebug`,
4. upload the APK artifact and update the rolling **android-latest** pre-release.

Download:

```
https://github.com/abuurulus/leafopen/releases/download/android-latest/leafopen-debug.apk
```

On a Pixel 7 Pro:

1. Open the link in Chrome.
2. Allow "Install unknown apps" for Chrome when prompted.
3. Open the downloaded APK → **Install**.
4. Grant camera permission on first use.

The debug APK is for field testing. It is signed with the Android debug key and **cannot** be
uploaded to Google Play.

### Build locally

Requirements: JDK 21, Android SDK (compile SDK 37), Node 24.

```bash
npm ci
npm run android:sync
cd android
./gradlew assembleDebug
# android/app/build/outputs/apk/debug/app-debug.apk
```

On Windows use `gradlew.bat assembleDebug`.

### Play Store release (not yet configured)

A Play Store submission needs a **release keystore**, a signed `.aab`, and store assets. Do not
commit the keystore. Generate it locally:

```bash
keytool -genkeypair -v -keystore leafopen-release.keystore \
  -alias leafopen -keyalg RSA -keysize 4096 -validity 10000
```

Then add a Gradle signing config fed by environment variables / GitHub secrets
(`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`,
`ANDROID_KEY_PASSWORD`) and run `./gradlew bundleRelease`. The repository deliberately does not
contain a release key or pretend that a debug APK is Play-ready.

Play Console also requires a privacy policy URL, data-safety declaration, content rating and
screenshots. LeafOpen stores photos locally and does not transmit them, so the data-safety form
is simple, but it must still be completed by the publisher.

The policy is served with the app at `/privacy.html`. After deploying, submit the absolute URL:

```text
https://<your-site>/privacy.html
```

For the Play Console **Data safety** form, the honest answers for this build are:

- No data collected or shared by the developer.
- Photos are processed on the device and are not uploaded.
- No analytics, advertising or crash-reporting SDK.
- Camera permission is used only for field capture.
- Users can delete all app data from Settings or by uninstalling.

Screenshots and a 512 × 512 icon are in `docs/screenshots/` and `public/icons/`. The ready-made
feature graphic, listing copy and data-safety answers are in
[`docs/play-store/`](play-store/README.md). Google Play also requires an App Bundle (`.aab`), not
the debug APK.

## 3. Install as a PWA (no APK)

1. Open the Render URL in Chrome on Android.
2. Tap the three-dot menu → **Add to Home screen** / **Install app**.
3. Launch from the home screen. The shell, model and saved sessions work offline after the
   first successful load.

The model and ORT runtime are cached under `leafopen-models-v1` and `leafopen-ort-v1`; the
inference worker reads them from Cache Storage, so an offline reload can still classify.

## 4. Verify a deployment

```bash
curl -sI https://your-site.onrender.com/ | grep -i cross-origin
curl -sI https://your-site.onrender.com/models/rice-v1/model.onnx | grep -i cache-control
```

Expected: both COOP and COEP headers on `/`, and `cache-control: public, max-age=31536000,
immutable` on the model. Then open the app, wait for **WASM · loaded in**, upload a rice photo,
and confirm a measured result or a review row. The Settings → Model section shows the same
version and metrics as `docs/MODEL_CARD.md`.
