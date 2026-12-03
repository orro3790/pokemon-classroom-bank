# Pokémon Bank

Choose the hosted classroom bank for Matt and Steve, or install a personal bank on your own computer. Both versions use the same roster, points and catch rules. Each teacher's board shows up to 12 students per page.

## Install Joy’s local bank

Install Python 3.10 or newer with SQLite 3.35 or newer, Git with sparse checkout and a current browser. Clone or update this repo, then double-click **Open Pokémon Bank.cmd**. The launcher downloads the Pokémon sprites on first use and opens the sign-in screen. Keep its terminal open during class.

Sign in with **joy** and **admin**, both lowercase. On first sign-in, choose a password and select **Save password**. You can keep using `admin`. Open **Teacher settings → Add class** to enter a class and student names. Later launches remember the new password. If you're upgrading the original single-user edition, keep the same data folder so Joy keeps her classes, points and Pokémon. To update a running copy, stop its terminal before reopening the launcher.

On macOS or Linux, run these commands in the cloned app folder (use `python3` if needed).

```sh
python fetch_sprites.py
python server.py --open
```

The local bank runs at [127.0.0.1:8765](http://127.0.0.1:8765/). After the first sprite download it works without internet access. Ctrl+C stops the foreground server. Use `--port 8766` to choose another port. Check the installed sprites with `python fetch_sprites.py --verify`.

## Matt and Steve

Open the [hosted classroom bank](https://pokemon-classroom-bank.pokemon-bank.workers.dev/) on an academy or home computer. Matt and Steve each have a private D1 database and an individual first-login password. The Joy starter account belongs to the personal local installation. [Cloudflare setup and migration](cloud/README.md)

Existing local Matt and Steve installations continue using their existing passwords and databases. For a fresh two-teacher local installation, run `python accounts.py` **before** the first server launch, then run the launcher. Use a separate `POKEMON_BANK_DATA` directory if this computer already has Joy’s bank.

## Teach a class

- **Sign in.** Use your teacher account. Title music starts when the browser allows autoplay. If prompted, select **Play music** or begin signing in. The speaker at the bottom right mutes all audio before sign-in. Signing in switches to the roster radio at a lower volume. Hover over the pocket radio to see the controls, or click to keep it open. The arrows choose among three Tatamusic recordings. The current song loops across classes. Station, pause and volume persist in this browser. Teacher settings have separate volume and mute controls for music and effects. This browser remembers both.
- **Browse.** Choose the month and class tab. Drag or swipe the class strip to see more tabs, or use its arrows. With a tab focused, use the arrow keys and Enter. The page arrows beside the class name browse students in larger classes. **Full screen** expands the board on the TV.
- **Award or remove group points.** Choose **Select**, then tap the students across any pages. **Select all** includes every active student in the class. Choose the coin with a plus or minus, enter the number of points per student, and press **Apply**. Cancel returns to your selection. A repeated submission after an interrupted response uses the same receipt.
- **Award an individual.** Outside selection mode, open a student card to choose a point reason or enter a custom adjustment.
- **Trade Pokémon.** Choose **Select**, tap two students in the same class, then choose **⇄ Trade**. Pick one Pokémon from each team and select **Confirm trade**. Each Pokémon keeps its level and Shiny status and takes the other Pokémon’s slot. Both students keep their points.
- **Manage a team.** Open a card and choose a slot. Catch into an empty slot, keep the result or re-roll once. Select an occupied slot to level up, choose **Show on board** or confirm release. A catch saves before the animation. If interrupted, reconnect to the local server and reload in the same browser and teacher account to finish it.
- **Read a reveal.** Type badges describe the default form. The sword shows base Attack and the shield shows base Defense. The crown marks Legendary and the diamond marks Mythical, using the PokéAPI species flags. The bank calls other Pokémon Standard. A separate sparkle marks an individual Shiny catch. A fresh catch samples all 1,025 species equally. The re-roll samples the remaining 1,024 equally. Each independently has a 1 in 64 chance of Shiny. Starters come from species without a predecessor and have normal coloring.
- **Manage classes.** Under **Teacher**, open **Add class**, enter a name and optionally paste one student per line. **Manage students** supports English and Korean names, removal and restoration with the same progress. **Rename class** changes the display name. Monthly timetable imports retain their original keys for reconciliation. **Class tabs** opens or hides a class on the board.
- **Manage access.** Choose **Change password** or **Sign out** in Teacher settings. Changing a password invalidates previous sessions and renews the active one. Sessions expire after 12 hours. Sign out when switching teachers on a shared TV.

## Private data and backups

The default Windows data directory is `%LOCALAPPDATA%\EiE\PokemonBank`. Systems without LOCALAPPDATA use `~/EiE/PokemonBank`. For another installation, set `POKEMON_BANK_DATA` for both the sprite installer and server. To share the artwork with a fictional test bank, pass `--db path/to/test.sqlite3` to both account setup and server.

| File | Contents |
| --- | --- |
| `bank.sqlite3` | The personal owner’s roster, or Matt’s on a two-teacher installation. Bank IDs, enrollments, teams, leads, points, imports, tabs and catch receipts. A fresh Matt bank includes the fictional Meadow Club. |
| `bank.steve.sqlite3` | Steve's classes and progress. Starts empty. |
| `bank.accounts.sqlite3` | Per-account scrypt salts and password hashes, hashed random session tokens and expiration times. |
| `sprites/` | Rebuildable artwork. |
| `cleared-cries/` | Optional local recordings with permission for app use. |

The server selects the bank using the authenticated session. Matt keeps his original file in place. The migration adds a nullable display-name column and initializes Steve's file separately. To back up, stop the server and copy the three SQLite files to private storage. Keep school exports and backups in Matt's own files. The browser stores audio preferences, the selected class and the identifiers needed to resume an unfinished catch. Private API responses use `Cache-Control: no-store`.

## Advanced roster tools

Open the [advanced local board](http://127.0.0.1:8765/?advanced=1) and sign in. Its Teacher panel includes file import, complete monthly reconciliation, export, evolution levels and the shiny preview.

For a CSV or TSV, choose **Import a class list**, select the student-name column and review the list before saving. A text file with one name per line also works. Importing the same class and month adds missing names. Use distinguishing initials or nicknames when two children share a display name.

The CLI prompts for the teacher's password when importing.

```sh
python import_class.py --file school-list.csv --list-columns
python import_class.py --teacher Steve --class-name "Grade 4A" --file school-list.csv --name-column "Student Name"
```

For monthly reconciliation, use the [eight-column example](examples/roster.csv). Keep the headers and each person's permanent Bank ID. Include a **Class** row for each group. Preview the complete month before applying it. Omitting a row or group hides that enrollment. Removed students retain their teams and points. **Download updated roster** includes classroom edits. The local administrator can also import a complete month into Matt's bank with `python server.py --import-csv path/to/roster.csv --open`.

Matt can put a private `roster-links.json` beside his database mapping months to HTTPS spreadsheet URLs. His sign-in is required to read those links through the board.

The [asset and source notes](MEDIA.md) give credits, measured sizes, audio substitutions and outstanding public-hosting permissions.
