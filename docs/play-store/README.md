# Play Store assets and listing

This folder holds the store listing material that can be produced from the repository. The
publisher still has to create the app in Play Console, own the upload key and sign the AAB.

## Assets

| Asset | File | Size | Status |
| --- | --- | --- | --- |
| App icon | `../public/icons/icon-512.png` | 512 × 512 PNG | ready |
| Feature graphic | `feature-graphic.jpg` | 1024 × 500 JPEG | ready |
| Phone screenshot — dashboard | `../docs/screenshots/mobile-dashboard.jpg` | 412 × 915 | ready |
| Phone screenshot — library | `../docs/screenshots/mobile-library.jpg` | 412 × 915 | ready |
| Phone screenshot — journal | `../docs/screenshots/mobile-journal.jpg` | 412 × 915 | ready |

The feature graphic is rendered from `artifacts/feature-graphic.html`; edit that file, then
re-run the screenshot step if the branding changes. Play requires at least two phone
screenshots, a 512 × 512 icon and a 1024 × 500 feature graphic.

## Listing copy

**App name (≤30 characters)**

```text
LeafOpen: Crop Leaf Check
```

**Short description (≤80 characters)**

```text
On-device rice leaf diagnosis, live counts and journal-ready exports.
```

**Full description**

```text
LeafOpen is a local-first field companion for photographing crop leaves and keeping an
organised, auditable record of what you saw.

• On-device rice classifier — 17 conditions from a 4.03M-parameter EfficientNet-B0 model.
  Photos and predictions stay on the phone; there is no cloud inference and no API key.
• Honest uncertainty — every result shows confidence and the top-2 margin. Weak images go to
  Needs review instead of being forced into a disease folder.
• Field capture — lock the crop, scan a reference frame, photograph the front leaf and watch
  live per-class counts update.
• Bulk upload — import a whole folder, quality-check every image and see the real reason a file
  failed (blur, exposure, glare, resolution, unreadable format).
• Duplicate transparency — the same bytes are flagged and counted, never silently skipped.
  Different angles and lighting are kept as separate photos.
• Journal export — verified folders plus manifest.csv, session_summary.csv, README.txt and the
  model card, with every QC flag and manual correction recorded.
• Works offline — the model and existing sessions remain available without a network.

Coverage is stated in the app: rice is live; the other 36 crops are stored, quality-checked and
manually labelable until a validated model exists. LeafOpen is a field aid, not a laboratory
diagnosis. Confirm important decisions with an agronomist or extension officer.

No account, no analytics, no advertising, no image upload.
```

## Data safety answers

- Data collected: **none**.
- Data shared: **none**.
- Photos: processed on the device, stored locally, not transmitted.
- Camera permission: used only for field capture.
- Analytics / advertising / crash-reporting SDKs: none.
- Users can delete all local data in Settings or by uninstalling.

## Before submitting

1. Create a publisher-owned upload keystore; never commit it.
2. Build a signed `.aab` (see `../docs/DEPLOY.md`).
3. Complete the content rating, target audience and data-safety forms.
4. Host `privacy.html` at a public HTTPS URL and paste it into Play Console.
5. Upload the icon, feature graphic and at least two screenshots.
