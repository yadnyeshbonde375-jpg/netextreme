# NetXtreme — Live Leaderboard (Supabase + Vercel)

This version removes the SQLite database that caused Vercel's
`attempt to write a readonly database` error.

The architecture is now:

Browser → Vercel Node backend → Supabase PostgreSQL

The browser never receives the Supabase service-role key.

## 1. Create the Supabase database

1. Create a Supabase project.
2. Open **SQL Editor → New query**.
3. Copy everything from `supabase_schema.sql`.
4. Run it.
5. Open **Table Editor** and confirm the `teams` table exists.

## 2. Get Supabase credentials

In your Supabase project, open the project's **Connect/API settings**.

You need:
- Project URL
- Secret/service-role key

The service-role key is a SERVER secret. Never put it in `public/app.js`, never use a `VITE_` variable for it, and never commit it to GitHub.

## 3. Local environment

Create a `.env` file in the project root. Use `.env.example` as the template.

Example:

SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
SUPABASE_SERVICE_ROLE_KEY=YOUR_SECRET_KEY
HOST_PIN=2468
HOST_TOKEN_SECRET=put-a-long-random-secret-here

This project uses Node's built-in `fetch`, so no Supabase npm package is required.

## 4. Run locally

Node 22.5+ is recommended.

```bash
npm run dev
```

Open:

http://localhost:3000

Test:
- Unlock scoring
- Add team
- Edit participants
- Score round 1/2/3
- Delete team
- Reset scores

Then check Supabase → Table Editor. The changes should be stored in `teams`.

## 5. Deploy to Vercel

Import the GitHub repository into Vercel.

In Vercel:
**Project → Settings → Environment Variables**

Add these variables for Production (and Preview/Development if desired):

- `SUPABASE_URL` = your Supabase project URL
- `SUPABASE_SERVICE_ROLE_KEY` = your Supabase secret/service-role key
- `HOST_PIN` = a strong event PIN
- `HOST_TOKEN_SECRET` = a long random secret

Redeploy after saving environment variables.

## 6. Why this fixes the old Vercel error

The old version opened `data/leaderboard.db` with Node SQLite. Vercel's deployed filesystem is not persistent writable storage for this database.

The new version does not open a SQLite file at all. Every write goes to Supabase PostgreSQL.

The frontend refreshes the leaderboard every 2 seconds. This is intentional: an in-memory SSE connection is not reliable across multiple Vercel serverless instances.

## 7. Security

The service-role key is used only by `server.js` on the server.

The host PIN protects all write operations:
- add team
- delete team
- edit participants
- score rounds
- reset scores

Change the default PIN before the event.

The host token is stateless and signed, so it remains valid across Vercel serverless invocations for up to 12 hours.

## 8. Git commands after changing the project

```bash
git add .
git commit -m "Fix Vercel database with Supabase"
git push
```

Vercel will deploy the new commit automatically if the repository is connected.

## Rubric

Round 1 — Mystery Makes History:
- Correct answer: 15
- Clear reasoning: 10
- Within time: 5

Round 2 — Packets Make Progress:
- Correct configuration: 20
- Full connectivity: 10
- Within time: 5
- Documentation best practice: 5

Round 3 — Pitch to Prosper:
- Clear presentation: 10
- Technical accuracy: 10
- Q&A: 10
- Team collaboration: 5
