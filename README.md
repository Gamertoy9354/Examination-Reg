# Kaushalya • Sports Week

A mobile-friendly registration portal for RNGPIT, Bardoli. One captain submits everyone, including reserves. Individual entrants register themselves. Students do not need accounts.

## Run locally

Use Node.js 24 and npm. From the project root run

```sh
npm ci
npm run dev
```

Open the URL printed by Vite. Without a database, **Admin** accepts `local-admin` and saves records under `~/.kaushalya-dev/registrations.json`. This mode is for one local development process. Keep it on localhost and use fictional data. Set `SW_LOCAL_DIR` to isolate different local installations.

To test Postgres locally, copy `.env.example` to `.env.local`, supply a test database URL and an admin password, then restart Vite. The deployed handler has no password or storage fallback.

## Deploy from GitHub

[Import this repository into Vercel](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FGamertoy9354%2FExamination-Reg&env=DATABASE_URL,ADMIN_PASSWORD&project-name=kaushalya-sports)

1. Create a dedicated PostgreSQL database, for example on [Neon Free](https://neon.com/pricing). Copy its pooled TLS connection string. Use a database role that can create tables and indexes in its own schema. Keep the tables private.
2. In [Vercel New Project](https://vercel.com/new), import `Gamertoy9354/Examination-Reg` on `main`. Keep the root directory at the repository root, the Vite preset, Node 24, build command `npm run build` and output `dist`. The Node function is `/api/sports`. Deploying only the static files omits the API.
3. Add the two server-side environment variables below in production. Give previews a separate database and password or leave them unconfigured. Do not use a `VITE_` prefix or commit secrets.
4. Deploy. The first API request creates `sw_settings`, `sw_entries` and an enrollment index, then seeds the catalog once. A redeploy preserves existing settings. After changing environment variables, redeploy to use them.
5. Before announcing the link, sign in at **Admin → Event settings** and check the title, tournament dates, IST deadline and instructions. Save changes. Check the rules for each sport. Use a separate preview database for trial entries.

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | A PostgreSQL URL with TLS, such as the pooled connection URL provided by Neon. |
| `ADMIN_PASSWORD` | A unique random password of at least 16 characters. Use a password manager. Rotation invalidates signed sessions. |

The design targets a small non-commercial event within free allowances. Check [Vercel Hobby usage](https://vercel.com/docs/plans/hobby), [eligibility](https://vercel.com/legal/terms) and [Neon limits](https://neon.com/pricing) before launch. Hosting eligibility and usage determine costs.

## College defaults

The January 2026 circular supplies the roster sizes. Its January 8 deadline and January 19–23 tournament dates have passed. The initial catalog is open with no automatic closing date. The event title, dates, general instructions and outdoor hardcopy reminder are editable.

| Event | Starters | Reserves | Divisions |
| --- | ---: | ---: | --- |
| Cricket | 11 | 4 | Boys, Girls |
| Volleyball | 6 | 6 | Boys, Girls |
| Kabaddi | 7 | 5 | Boys, Girls |
| Tug of War | 10 | 0 | Boys, Girls |
| Kho-Kho | 9 | 3 | Girls |
| Chess, Carrom, Badminton, Table Tennis | 1 each | 0 | Boys, Girls |
| 100 Meter Race, Shot Put, Discus Throw | 1 each | 0 | Boys, Girls |
| 400 Meter Relay Race | 4 | 0 | Boys, Girls |

The captain starts as player 1. Listed reserves are mandatory by default. Set the minimum reserve count to zero to make them optional. The captain declares the division for the team. For individual eligibility checks, add a member question and apply a rule per division. Confirm the prescribed outdoor hardcopy format with the college before accepting the generated receipt as a substitute.

## Configure a sport without code

- Open **Admin → Sports & rules**. Edit, duplicate or add a sport. A new category creates its own catalog filter. Hiding a sport preserves the report history.
- Configure divisions, roster ranges, whether the captain plays, team names, entry limits and duplicate checks. Event settings also control the maximum number of distinct sports per student.
- Add questions per entry or person. Supported types include dropdowns, numbers, email, phone and short text. The captain can paste the remaining roster from a spreadsheet in the column order shown on the form.
- Add roster rules. Choose a group, a member question and a comparison. Limit a rule to a division or a matching entry answer. All applicable rules must pass. Choices support quotas, exact counts, equality and uniqueness. Numeric comparisons support upper and lower bounds.
- For example, add a required **Year** dropdown per person. Choose **Starters → Year → At least**, set the count to **2** and the matching answer to **1st**. Add a second rule **Everyone → Department → All the same** to require a shared department. To apply the first rule only to junior teams, add a **Format** dropdown once per entry and choose **If Format equals… → Junior**.
- Names and enrollment numbers are core identity fields. Each enrollment must be unique inside a roster. Enrollment values are case-insensitive and accept letters, digits, slash and hyphen. The editor supports up to 60 starters, 60 reserves, 24 questions and 50 rules per sport. A new comparison type requires extending `src/domain.ts` and its editor UI.

## Reports and operations

Students should download their confirmation PDF before leaving. In **Admin → Registrations**, refresh to include new entries. Select **All sports** or a sport, then download its A4 report. Search filters the list only. Expand a record to reprint a receipt. Reports use the original answers, question labels, sport name and submission timestamp. Names using scripts beyond the bundled Roboto font may need additional PDF fonts.

Only the organizer signs in. Admin cookies last eight hours and use HttpOnly and SameSite Strict, plus Secure on Vercel. Login throttling is per running instance. A submission records an enrollment claim without verifying the person's identity. Share the form with the intended students, check questionable rosters with captains and close registration after the deadline. Treat exported files as confidential. Establish a retention and backup plan with the college. For a new season use a separate database to isolate enrollment and capacity checks.

## Verification and layout

```sh
npm test
npm run build
npm run test:browser
```

The browser smoke test uses installed Chrome through Playwright. It uses temporary data, exercises a cricket team, chess participant and admin-created sport, and saves sample PDFs under `output/pdf/`. For PostgreSQL testing, optionally set `SW_API_TEST_DATABASE_URL` for the API tests or `SW_TEST_DATABASE_URL` for the browser test. Each must point to a fresh, disposable test database. Tests insert records and change settings.

- `src/defaults.ts` holds the initial catalog. `src/domain.ts` shares schema validation and roster rules between browser and server.
- `src/Registration.tsx`, `src/Editor.tsx` and `src/Admin.tsx` implement the three workflows. `src/report.ts` loads the PDF engine only when exporting.
- `api/sports.ts` is the Vercel entry point. `server/handler.ts` authorizes requests. `server/store.ts` serializes PostgreSQL updates so capacity and duplicate checks run in the same transaction as each insert.
- [Artwork and generation prompts](ARTWORK.md) document the two original illustrations.
