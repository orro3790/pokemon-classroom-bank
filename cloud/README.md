# Hosted classroom bank

Workers serves versioned artwork and audio directly as static assets. The Python Worker handles the sign-in shell and `/api/*`. An HTTP visit redirects to HTTPS before showing the sign-in form. Matt and Steve each have a D1 database with the same relational tables as their local bank. A third D1 database holds salted password digests, login throttling and expiring sessions. The installed Worker has no Joy account or default public password.

## Build and run

The hosted build uses Python 3.11 or newer (with SQLite serialization), Node.js with npm, and Wrangler 4.170.0. The personal installer needs only the tools listed in the main README.

```sh
python fetch_sprites.py
python cloud/build.py
npx wrangler@4.170.0 dev --config cloud/wrangler.toml
```

Use `cloud/setup.py` with fictional local Matt and Steve databases to seed Wrangler’s **local** D1 before testing. Supply their shared base file with `--db` and a private directory outside the checkout with `--credentials`. The script derives Steve’s sibling filename.

## First production installation

Sign in with `npx wrangler@4.170.0 login`. The three D1 bindings in `wrangler.toml` identify this installation. On another Cloudflare account, create three empty D1 databases and update the binding IDs. Back up the local banks and pause classroom edits during cutover.

```sh
python cloud/setup.py --remote --db "/private/path/bank.sqlite3" --credentials "/private/path/hosted-access"
python cloud/build.py
npx wrangler@4.170.0 deploy --config cloud/wrangler.toml
```

Setup reads a consistent SQLite backup for each teacher. It verifies every row in all nine roster and progress tables against D1. It records the snapshot fingerprint and refuses to overwrite a different migration. Local account hashes, sessions and private spreadsheet links stay on the computer. Supply each teacher their own generated first-login password privately. Their first sign-in opens the password change form. Store the generated files in the operating-system user’s private folder.

For subsequent releases, build and deploy the Worker and static assets. The local and hosted installations maintain separate progress after cutover. Use D1 Time Travel or an owner-only export for hosted recovery.

## Classroom writes

A Worker isolate can reuse a teacher’s SQLite snapshot after checking its D1 revision. Catch receipts are read by request ID. Monthly source CSVs are loaded only for export. The shared classroom rules run on an isolated working copy. Changed rows and the revision guard commit together in a D1 batch. When simultaneous edits conflict, the Worker retries against the latest state. A point or team action returns the affected students to the browser. Sign-in, private API responses and the HTML shell use `no-store`; content-versioned media use immutable caching.
