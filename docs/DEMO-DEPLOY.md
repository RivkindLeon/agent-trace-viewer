# Public demo deployment

The public demo is https://agent-log-lens-demo.leonr236.chatgpt.site/. It is a static ChatGPT Site
(`appgprj_6b35a507346881919bc8e165d3150f9e`) with public access. Its source repository is separate from
this GitHub repository; only generated build artifacts and a hosting manifest are pushed there.

1. Run `npm ci && npm run check && npm run demo:package` from this repository.
2. Copy the contents of `release/demo-site/` into the Site source repository and commit/push its `main` branch.
   Do not copy fixtures, logs, `.env` files, or credentials. Obtain a short-lived source-repository write
   credential through Sites; do not save it in either repository.
3. Package `.openai/` and `dist/` from that exact source commit into a tar archive. Save a Site version with
   that commit SHA and archive, then deploy the saved version. Wait for `status=succeeded`.
4. Verify the public URL and `/app.js`, `/app.css`, and `/demo.js` return HTTP 200 without login. In a 390 px
   Chromium viewport, verify all three samples load, no page errors occur, and the page has no horizontal
   overflow. The local browser tests do not replace this live check.

The initial deployment used source commit `aecb770169977271a78e26c64933787a2b2d1c37` and Sites deployment
`appgdep_6b35a58080b48191a43d01d146320d3e` on 2026-12-31. The site does not auto-update when this
repository changes; repeat the steps above after future viewer changes.
