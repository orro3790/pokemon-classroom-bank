# Pokémon Bank

Pokémon Bank is a local classroom reward board for a teacher and a classroom TV. Students earn market-day points and collect Pokémon in six team slots. The first launch creates **Meadow Club**, a fictional class with 12 students. Each teacher can import their own classes. The bank saves points, teams and rosters in SQLite on the teacher’s computer.

## Give this to your AI installer

> Install Pokémon Bank from https://github.com/orro3790/pokemon-classroom-bank on this computer. Follow the first-time setup below. Download and verify the sprite cache, launch the board, then open the shiny catch preview in the practice class to check it. Show me how to reopen the board and where it saves my data.

## First-time setup

Use a recent desktop browser, Git with sparse-checkout support, and Python 3.10 or newer with SQLite 3.35 or newer. The app uses Python’s standard library. The first setup needs an internet connection to GitHub. Once the artwork is cached, the classroom board works offline.

```sh
git clone https://github.com/orro3790/pokemon-classroom-bank.git
cd pokemon-classroom-bank
```

**Windows:** Double-click **Open Pokémon Bank.cmd** in the cloned folder. It finds Python, installs or verifies the sprites, starts the server and opens the board. Keep its terminal window open during class. Use the same launcher next time.

**Terminal setup on Windows, macOS or Linux:** Run these commands in the cloned folder. Use `python3` on systems where that is the Python 3 command, or `py -3` on Windows if needed.

```sh
python fetch_sprites.py
python fetch_sprites.py --verify
python server.py --open
```

The download pins the sprite and species-data revisions used by this edition. Verification checks the SHA-256 hashes of all **4,098 sprites for 1,025 species**. The cache takes about 112 MiB of disk space. Git also uses temporary space during setup. If setup is interrupted or verification fails, rerun `python fetch_sprites.py`.

### Check the installation

1. Open the [classroom board](http://127.0.0.1:8765/). A new installation shows **Meadow Club**. Click a student to see their starter Pokémon.
2. Open **Teacher → Preview shiny catch**. The ball should spin, the silhouettes should scroll, and a shiny Pikachu should appear. With reduced motion enabled, the preview skips the spin and scroll. **Close preview** returns to the teacher controls.
3. An installer can also check the [health endpoint](http://127.0.0.1:8765/api/health) for `{"app":"eie-creature-bank"}` and the [Pikachu sprite](http://127.0.0.1:8765/sprites/25.png) for a valid PNG.

**Reopen the board.** If the server is running, open the classroom address again. After a restart, use the Windows launcher or run `python server.py --open`. Press Ctrl+C in the server terminal to stop it. If another app occupies port 8765, run `python server.py --port 8766 --open` and use port 8766 in the checks above.

## Classroom controls

- **Award points.** Open a student card. **Good job**, **Participation** and **Speaking English** add one point. **Not listening**, **Bad attitude** and **Too much Korean** subtract one. To enter a custom amount, type `+40` or `-5` in **Adjust points** and click **Apply**.
- **Change several balances.** Click **Select students**, choose cards individually or click **Select whole class**, pick the reason and apply the change. Selection includes students on other pages of the same class.
- **Catch and train.** Select an empty slot and click **Catch a Pokémon**. A student can keep the catch or re-roll once. A catch saves before the reveal and can resume after a reload. **Level up** raises the selected Pokémon’s level. Evolution levels default to 10 and 20 and can be edited under **Teacher → Evolution levels**.
- **Manage teams and students.** **Make lead** sets the Pokémon on the class board. **Release** asks for confirmation. Points belong to the student. Open **Teacher → Manage students** to add, rename, remove or restore a student. Restoring a student brings back their team and balance.
- **Use the TV.** Open **Full screen** on the classroom display. Boards show up to 12 students per page. **Teacher → Class tabs** controls which groups appear.

## Set up your own class

**By hand:** Open **Teacher → Import a class list**, enter a class name and type or paste one student display name per line. You can paste a name column straight from Excel. Click **Save class**. You can also save an empty class and add children individually under **Manage students**.

**From a school spreadsheet:** Export the relevant sheet as UTF-8 CSV or TSV. Choose it under **Roster file**, select whichever column contains the student names, and review the editable list before saving. A plain `.txt` file with one name per line also works. If two children share a name, use a distinguishing initial or nickname.

The filing month defaults to the current month. You can keep using that class all year. Saving the same class name and filing month again adds missing names, keeps existing balances and teams, and leaves other classes alone. Use **Manage students** for renames or withdrawals. The app assigns Bank IDs automatically.

### If an AI is helping with the roster

> Help me import my class into Pokémon Bank. Work with the roster locally on my computer. Use the class and display-name columns I identify. If the file has several homerooms, import each separately. Keep student records out of Git, GitHub and online conversion tools.

With the board running, the AI can inspect UTF-8 CSV or TSV headings and import the selected column:

```sh
python import_class.py --file "school-list.csv" --list-columns
python import_class.py --class-name "Grade 4A" --file "school-list.csv" --name-column "Student Name"
```

For an Excel workbook, the AI can read the chosen sheet locally, combine first and last names if needed, and save one display name per line in a temporary UTF-8 text file. Import it with `python import_class.py --class-name "Grade 4A" --file "names.txt"`. Add `--period 2027-03` to choose a filing month or `--port 8766` for a board on another port. The command reports the added and existing counts.

### Advanced monthly rosters

Schools maintaining a full monthly timetable can use the [eight-column example](examples/roster.csv). Keep its headings, use a `YYYY-MM` period, and include one **Class** heading row per group. Give each student a unique **Bank ID** and keep that ID across groups and months to preserve their bank.

Open **Teacher → Monthly roster CSV**, review the enrollment counts and click **Apply roster changes**. This option reconciles a **complete month**. Omitting an active row or an entire group can hide that enrollment or group. **Download updated roster** exports classroom edits in this format. The same complete-month import is available with `python server.py --import-csv path/to/your-roster.csv --open` while the server is stopped.

## Where your data lives

| Computer | Default data folder |
|---|---|
| Windows | `%LOCALAPPDATA%\EiE\PokemonBank` |
| macOS and Linux | `~/EiE/PokemonBank` |

`bank.sqlite3` contains the teacher’s rosters, balances, collections and receipts. To back it up, stop the server and copy that file to a private location. The `sprites` subfolder can be rebuilt by the installer. For a separate profile, set `POKEMON_BANK_DATA` to the same absolute directory for **both** the installer and the server.

Teachers who want links to their roster spreadsheets can put a `roster-links.json` file beside `bank.sqlite3`. Use a JSON object mapping months to HTTPS spreadsheet URLs. Restart the server to load the links.

## Credits

The bundled species catalog uses PokéAPI data. [Data license and notices](licenses/PokeAPI-data.md)

The roster, points, classroom controls and catch reveal run locally. The installer retrieves Pokémon names and artwork from the [PokéAPI data repository](https://github.com/PokeAPI/pokeapi) and the [PokéAPI sprite archive](https://github.com/PokeAPI/sprites). The archive credits The Pokémon Company for the artwork and supplies a [license notice](https://github.com/PokeAPI/sprites/blob/97d1af6e69e0ca7b988526c1722d4e7f63ab5790/LICENCE.txt), which the installer copies into the sprite cache.

The spinning ball and empty-slot still are rendered adaptations of Tipatat Chennavasin’s *Low Poly Pokeball*, posed, lit and animated for this app. [Model and artist](https://poly.pizza/m/5XpesCyaPe-) · [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)

The classroom backgrounds and point icons were drawn for the bank. The teacher and class icons and control colors come from English Beyond the Classroom. Nunito and NanumSquareRound are bundled with their font licenses. [Nunito license](public/fonts/nunito/OFL.txt) · [NanumSquareRound license](public/fonts/nanum-square-round/OFL.txt)
