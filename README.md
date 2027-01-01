# RNGPIT Sports Carnival 2k27

A mobile-friendly registration portal for RNGPIT, Bardoli. One captain submits everyone, including reserves. Individual entrants register themselves. Students do not need accounts.

The 2027 homepage features a gallery of the 2026 carnival. The original photos and archive stay local. The site serves compressed WebP copies in `public/highlights/2026`. Edit the photo order, captions and focal positions in `src/Highlights.tsx`.

Supabase Postgres holds the event configuration, eligibility rules, entries and rosters. Vercel serves the React site and its server-side API. The server connects through Supabase's shared transaction pooler. The browser never receives database credentials.

## Run locally

Use Node.js 24 and npm. From the project root run

```sh
npm ci
npm run dev
```

Open the URL printed by Vite. Without a database, **Admin** accepts `local-admin` and saves records under `~/.kaushalya-dev/registrations.json`. This mode is for one local development process. Keep it on localhost and use fictional data. Set `SW_LOCAL_DIR` to isolate different local installations.

To test Supabase locally, copy `.env.example` to `.env.local`, supply a **test project** transaction pooler URI and an admin password, then restart Vite. A loopback PostgreSQL URL is also supported for local integration tests. The deployed handler has no password or storage fallback.

## Deploy from GitHub

[Import this repository into Vercel](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FGamertoy9354%2FExamination-Reg&env=DATABASE_URL,ADMIN_PASSWORD&project-name=kaushalya-sports)

1. Open the existing **Sports-week-registration** project in the [Supabase dashboard](https://supabase.com/dashboard). Choose **Connect → Direct → Transaction pooler → URI**. Use the shared pooler on port `6543`. Replace the password placeholder, including brackets, with the URL-encoded database password. Encode only the password and keep the completed URI private. See [Supabase connection options](https://supabase.com/docs/guides/database/connecting-to-postgres).
2. In [Vercel New Project](https://vercel.com/new), import `Gamertoy9354/Examination-Reg` on `main`. Keep the root directory at the repository root, the Vite preset, Node 24, build command `npm run build` and output `dist`. The Node function is `/api/sports`. Deploying only the static files omits the API.
3. Add the two server-side environment variables below in production. Give previews a separate database and password or leave them unconfigured. Do not use a `VITE_` prefix or commit secrets.
4. Deploy. The **Sports-week-registration** project has already been initialized. On an empty, dedicated Supabase project the first request creates the private schema and seeds the catalog once using a database owner connection. Redeploying preserves settings and entries. After changing environment variables, redeploy to use them.
5. Before announcing the link, sign in at **Admin → Event settings** and check the title, tournament dates, IST deadline and instructions. Save changes. Check the rules for each sport. Use a separate preview database for trial entries.

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | The Supabase transaction pooler URI. Example format below. |
| `ADMIN_PASSWORD` | Use at least 12 random characters that are not used anywhere else. The server refuses fewer than 4. Changing it signs every organizer out. |

```text
postgresql://postgres.PROJECT_REF:ENCODED_PASSWORD@aws-INDEX-REGION.pooler.supabase.com:6543/postgres
```

For projects with integration-managed variables, the server checks `SUPABASE_DB_URL`, then `DATABASE_URL`, then `POSTGRES_URL`. Configure only one of these for this app. Verify the chosen value points at the intended project's transaction pooler. No Supabase API key is required.

The design targets a small non-commercial event within free allowances. Check [Vercel Hobby usage](https://vercel.com/docs/plans/hobby), [eligibility](https://vercel.com/legal/terms) and [Supabase limits](https://supabase.com/pricing) before launch. Hosting eligibility and usage determine costs.

## Supabase storage and privacy

In **Table Editor**, select the `sports_week` schema. The single row in `settings` stores the catalog, registration counts and configuration revision. The `registrations` table contains one row per submission with the full roster under `data`. Generated columns show the captain, sport, category (stored as `division`) and team. Use the web admin to change settings so validation and counters remain consistent.

The private schema also contains `office` for payment and contributor metadata and `files` for uploads, and `limits` counts password attempts. All five tables have row-level security enabled. Keep this schema outside the Data API's exposed schemas. Student access goes through the Vercel function. It validates the submission, checks existing enrollments and capacity, and commits the roster, payment associations and count in one database transaction. The admin session protects reporting and changes to the catalog. PDFs are generated on demand and do not require a public bucket.

The backend disables prepared statements for transaction pooling and verifies the pooler's hostname and certificate with the [Supabase public CA](https://supabase.com/docs/guides/platform/ssl-enforcement) bundled in `server/supabase-ca.ts`. Update this public trust anchor when Supabase rotates its root. Keep the database password separate from the admin password.

On a fresh deployment, check that the sports catalog loads and the admin entry count agrees with the database. Existing local development files and unrelated databases are never imported automatically.

## College defaults

The January 2026 circular supplies the roster sizes. Its January 8 deadline and January 19–23 tournament dates have passed. The initial catalog is open with no automatic closing date. The event title, dates, general instructions and outdoor hardcopy reminder are editable.

| Event | Starters | Reserves | Categories |
| --- | ---: | ---: | --- |
| Cricket | 11 | 4 | Boys, Girls |
| Volleyball | 6 | 6 | Boys, Girls |
| Kabaddi | 7 | 5 | Boys, Girls |
| Tug of War | 10 | 0 | Boys, Girls |
| Kho-Kho | 9 | 3 | Girls |
| Chess, Carrom, Badminton, Table Tennis | 1 each | 0 | Boys, Girls |
| 100 Meter Race, Shot Put, Discus Throw | 1 each | 0 | Boys, Girls |
| 400 Meter Relay Race | 4 | 0 | Boys, Girls |

The captain starts as player 1. Listed reserves are mandatory by default. Set the minimum reserve count to zero to make them optional. The captain selects the category for the team. For individual eligibility checks, add a member question and apply a rule per category. Confirm the prescribed outdoor hardcopy format with the college before accepting the generated receipt as a substitute.

## Configure a sport without code

- Open **Admin → Sports & rules**. Edit, duplicate or add a sport. A new sport type creates its own catalog filter. Hiding a sport preserves the report history.
- Configure categories, roster ranges, whether the captain plays, team names, entry limits and duplicate checks. Event settings also control the maximum number of distinct sports per student.
- Add questions per entry or person. Supported types include dropdowns, numbers, email, phone and short text. The captain can paste the remaining roster from a spreadsheet in the column order shown on the form.
- Every sport starts with Department, Class (23, 24, 25, 26), Division (A, B, C, NA) and T-shirt size for each person. Choose S, M, L, XL or XXL, or select Other and type a size. Category (Boys or Girls) is selected once per registration. For spreadsheet paste, use Name, Enrollment number, Department, Class, Division, T-shirt size. Use the full department name and enter custom sizes directly, such as 3XL. Sizes appear in the detailed PDFs and Excel reports. The college team sheets retain their prescribed layout.
- Choose **Team PDF format** in the sport editor. The outdoor formats add Mobile number after Division, and the cricket format adds an optional CricHeroes ID last. Enter the vice-captain directly after the captain, followed by other players and then reserves. The team list uses the enrollment number as PEN.
- Use **Event settings → Organizing Committee** to edit names and roles on the homepage, in the guidelines and on PDF report covers. Remove all members to hide the section.
- Add roster rules. Choose a group, a member question and a comparison. Limit a rule to a category or a matching entry answer. All applicable rules must pass. Choices support quotas, exact counts, equality and uniqueness. Numeric comparisons support upper and lower bounds.
- For example, choose **Starters → Class → At least**, set the count to **2** and the matching answer to **26**. Add a second rule **Everyone → Department → All the same** to require a shared department. To apply the first rule only to junior teams, add a **Format** dropdown once per entry and choose **If Format equals… → Junior**.
- Names and enrollment numbers are core identity fields. Each enrollment must be unique inside a roster. Enrollment values are case-insensitive and accept letters, digits, slash and hyphen. The editor supports up to 60 starters, 60 reserves, 24 questions and 50 rules per sport. A new comparison type requires extending `src/domain.ts` and its editor UI.

## Reports and operations

**Download team PDF** creates a printable outdoor list. **Detailed receipt PDF** includes individual academic details and additional answers. Admin reports include the printable forms at the end. **Team sheets PDF** downloads only the printable lists for the selected sport or all applicable sports.

The layouts in `public/team-forms.pdf` come from pages 2 and 3 of the college notice. `src/teamSheets.ts` fills each 15-row page using the configured event title, submission date in India and tournament dates. Unset dates leave the term line blank. Older records retain the captain phone where available and leave missing answers blank. Collect the captain, C.R. and head of department signatures on paper.

**Admin → Statistics** opens first. It counts entries and participants by sport and category with Outdoor, Indoor and Athletics totals, and students by department, class and number of sports. An entry is one team or one individual. Participants counts everyone on a roster, so a student in three sports counts three times there and once under **Students**. Deleted and cancelled entries are excluded. Entries with a missing receipt are included. The dashboard checks for changes every five seconds while its tab is visible and downloads only what changed. It pauses while an edit form is open. Select a sport or a count to open its registrations.

**Admin → Registrations** shows every entry in one place. Search by name, enrollment, team, phone, email or reference, and filter by sport, category or department. **Entries** lists teams and individuals, and **Students** lists each person once with all their sports. Select a row to see its roster, contact details, receipts and downloads. The summary charts and T-shirt counts follow the filters. New registrations appear by themselves. Select **Refresh** to reload everything. Select a sport and category for the PDF or Excel export. Combined Excel reports have an overview and separate sheets per category. Only confirmed entries are exported. Search and department filter the list only. Open a record to reprint a receipt. Names using scripts beyond the bundled Roboto font may need additional PDF fonts.

### Correcting registrations

Open a team or individual entry in **Admin → Registrations**. **Edit registration** opens the full form, including each participant and their T-shirt size. Edits use the sport’s current fields and rules and can be saved after the public deadline. Confirm corrections with the student before saving. Changing the name alone keeps the payment attached to its original enrollment and leaves the payment record’s name intact. A new enrollment requires that student’s own receipt or payment code. If the captain or individual enrollment changes, copy the replacement private status link shown after saving and give it only to the new contact.

**Delete registration** moves the entry to **Deleted**, disables its private status link, excludes it from reports and frees its active slots. The registration and private payment records remain in the database. To reverse a deletion, open the entry in **Deleted** and click **Restore registration**. Restoration checks capacity, duplicate enrollment and cross-sport limits. A previously cancelled entry returns as cancelled.

## Fee receipts and photography

- **Pharmacy students and students of class 23 or older pay no fee.** The receipt step is hidden for them and their registration is confirmed on submission. In a team, only the other members attach receipts. The admin area, Excel report and **Verification.xlsx** show **Not required** for them. The rule reads each student's Department and Class answers and lives in `exempt` in `src/domain.ts`.
- In team events, enter each enrollment number and attach that student’s receipt below their details on **Captain** or **Roster**. The same controls appear for all reserves. Individual competitors attach theirs on **Review**. Selected files stay in the tab until submission. A successful submission links every student to their private payment record in the database.
- In **Admin → Registrations**, open one team and select **Team receipts ZIP**. The ZIP contains the current stored receipts in roster order and a **Verification.xlsx** checklist with names, enrollments, roles, payment status, ERP references, timestamps and matching filenames. Each download checks file size, type and SHA-256 against the saved payment before creating the archive. Store the downloaded ZIP privately. The manual recheck columns stay in your local Excel copy.
- Every other participant, including reserves and any non-playing captain, pays ₹200 once via **ERP → Event Registration → Sports Carnival**. Cricket requires a receipt from each non-exempt student among the 11 players (including the captain) and 4 reserves. Keep Sports per student set to 0 for unlimited events. The captain attaches a PDF (up to 2 MB and 10 pages) or PNG/JPG/JPEG for each student. For later sports, enter the same enrollment number and the saved receipt is used automatically. Anyone who enters that number can reuse its receipt, so check rosters for unexpected names. Save the private status link and do not forward the entire team's link.
- **Admin → Payments** lets organizers search, view and download receipts. Registration and PDF access are automatic once every participant has a saved receipt. The app does not check the amount, payer or transaction with ERP. All active registrations with complete receipts qualify, including previously pending or rejected submissions. Cancelled and deleted entries stay inactive. The same file cannot be credited to a different student.
- **Admin → Photos** creates or rotates a sport's contributor password and removes photos. Send only that sport's password to its photographer. Use `/#upload` to sign in and publish. An account can upload only to its assigned sport. New photos appear on the homepage and at the top of that sport's registration page. Albums refresh on page load, when returning to the tab and every minute while visible. Password changes invalidate existing contributor sessions.
- The server converts photos and image receipts to JPEG. Public photos and private receipts are separate file types. Unclaimed uploads expire after two hours and are removed on subsequent uploads. File storage is budgeted at 350 MB total, including up to 80 MB of temporary receipts. One network can hold 40 MB of them, after which its own oldest uploads are replaced. Albums allow 60 photos per sport. Monitor database usage and plan backups and retention with the college.
- Admin and photo cookies last eight hours and use HttpOnly and SameSite Strict, plus Secure on Vercel. Password attempts are limited to 20 in ten minutes per network, counted in the database for all instances. Use a long random admin password. Treat payment codes, status links, exports and receipts as confidential. For a new season use a separate database to isolate payment and enrollment checks.

## Verification and layout

```sh
npm test
npm run build
npm run test:browser
npm run test:built
```

The browser smoke test uses installed Chrome through Playwright. It uses temporary data, exercises a cricket team, chess participant and admin-created sport, and saves sample PDFs under `output/pdf/`. For PostgreSQL testing, optionally set `SW_API_TEST_DATABASE_URL` for the API tests or `SW_TEST_DATABASE_URL` for the browser test. Each must point to a fresh, disposable test database. Tests insert records and change settings.

- After the browser test, run `python tests/check-team-pdfs.py` with PyMuPDF installed to verify the 61 dummy players, empty rows and signature labels in the five outdoor forms and combined reports.
- `src/defaults.ts` holds the initial catalog. `src/domain.ts` shares schema validation and roster rules between browser and server.
- `src/Registration.tsx`, `src/Editor.tsx` and `src/admin/Dashboard.tsx` implement the three workflows. `src/report.ts` loads the PDF engine only when exporting.
- `api/sports.ts` is the Vercel entry point. `server/handler.ts` authorizes requests. `server/store.ts` serializes PostgreSQL updates so capacity and duplicate checks run in the same transaction as each insert.
- [Artwork and generation prompts](ARTWORK.md) document the two original illustrations.
