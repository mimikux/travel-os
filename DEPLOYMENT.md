# Travel OS deployment SOP (2026-12-20)

## Active architecture

GitHub is the source of truth for the frontend. Cloudflare Pages hosts the existing site; Supabase remains the unchanged backend. Do not use the old Supabase release helper for routine frontend updates. Do not recreate or reconnect the Cloudflare project for ordinary releases.

- Repository: mimikux/travel-os, branch main
- Source: travel-os/ (the root-level legacy files are not the Cloudflare release source)
- Workflow: .github/workflows/cloudflare-pages.yml
- Validator: scripts/validate-travel-os.py
- Target: existing Cloudflare Pages project mtravel, Direct Upload, production branch main
- Production: https://mtravel.pages.dev/travel-os/
- GitHub Actions secrets: CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID. Never print, copy into source, request in chat, or change the token for routine releases.
- Old GitHub Pages workflow is manual-only. Existing Cloudflare Direct Upload remains the fallback.

## Routine release

1. Read the latest main commit, compare the actual live assets with the repository before editing, and stop if any unintended divergence exists. Back up the current release.
2. Patch only requested files; preserve PWA paths, service worker cache version, Supabase auth/data, public share links, and unaffected assets.
3. Run python3 scripts/validate-travel-os.py travel-os; test the changed behavior without mutating live trip data. Update the validator's explicit asset allowlist only for intentional file changes.
4. Commit the release to main (use a safe fast-forward / expected SHA). Push triggers CI. The workflow stages only travel-os/ under dist/travel-os, runs static validation, then deploys a preview with Wrangler to the existing mtravel project.
5. The workflow compares every preview asset byte-for-byte against the staged sources. Production is only deployed from main after this verification succeeds.
6. Check the GitHub Actions run and each preview/production publish and verification step. The workflow verifies every production file directly; also check the public URL and reported app version. Distinguish public/static validation from authenticated UI testing. Do not claim a release succeeded if the workflow or live checks fail.
7. Backend changes remain separate via Supabase's existing authorized deployment path. Frontend releases must not change database rows or auth. Never clear PWA IndexedDB.
8. If CI fails, inspect the failed step and logs; for auth expiry have the owner rotate the GitHub secret without exposing its value. Preserve production. Avoid blind retries. If rollback is needed, restore a verified source snapshot and use the same release pipeline or the verified Cloudflare rollback facility.

## First verified GitHub Actions release

- v1.6.25 source backup: 1cac465864929aa51d1fb5bbd1678a1401372ba2
- v1.6.26 release commit: 7fcde7b021635961d0a24f7f0340d6c7d2b5f050
- Preview run: https://github.com/mimikux/travel-os/actions/runs/50598823778 (attempt 2 succeeded)
- Production run: https://github.com/mimikux/travel-os/actions/runs/50611982245 (succeeded)
- Production deployment URL reported by Wrangler: https://e9c2bfa0.mtravel.pages.dev
- 22/22 assets verified at preview and production; original public site retained. Only app.js, index.html, and service-worker.js changed relative to the v1.6.25 live snapshot.
- No Supabase data writes; authenticated UI end-to-end test not performed. Full Cloudflare control-plane manifest was not accessible through the old connector; verification used deployment success plus per-file byte comparison.
