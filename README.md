# 💌 Warmline

**Cold emails that feel warm.** A cold-emailing tool for students and early-career people who want to work at Indian startups.

Drop in your CV and Warmline:

1. **Reads your background**: education, companies, skills, interests and cities. You check every fact.
2. **Finds the right people**: it ranks founders and hiring-team members at 393 Indian startups by what you have in common.
3. **Shows each person's profile**: background, company, hiring team size, LinkedIn and a best-guess email.
4. **Writes a short email from true facts only**, with a live Email Coach that flags anything not in your facts.
5. **Tracks your outreach** on a drag-and-drop board, with follow-up reminders.

No API keys. No paid services. Built with Node.js, Express and plain JavaScript.

> 🔒 **Safe by default:** test mode sends every email to **your own inbox**, never to the person.

---

## Quick start

**You need:** [Node.js 20 or newer](https://nodejs.org)

Download or clone this repository, then in the project folder run:

```bash
npm install
npm start
```

Open **http://localhost:3000** and click **"use a sample CV"** to try the whole flow, or drop in your own CV (PDF).

---

## How to use it

| Step                        | What you do                                                                                                            |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| **1. Post your CV**         | Drop your PDF into the envelope, or paste the text.                                                                    |
| **2. Check your passport**  | Remove anything wrong and add anything missing. Emails only use what is here.                                          |
| **3. Fill in one sentence** | Your level, the kind of role, cities and the sectors you care about. Then click **Find my people**.                    |
| **4. Pick people**          | Browse **Best matches**, **Founders** or **Hiring teams**. Click a name for their profile, and **+ Add** to pick them. |
| **5. Write and send**       | Edit each email. The **Email Coach** scores it live. Click **Send test to my inbox**.                                  |
| **6. Track**                | Drag cards between Drafted, Sent, Replied, Call booked and Closed.                                                     |

---

## Send a test email to yourself (optional)

Without this, emails go to a free [Ethereal](https://ethereal.email) test inbox and you get a preview link.

1. Turn on **2-Step Verification** on your Google account.
2. Create an **App Password** at https://myaccount.google.com/apppasswords
3. Copy the example settings file:
   ```bash
   cp .env.example .env
   ```
4. Fill in `.env`:
   ```
   SMTP_HOST=smtp.gmail.com
   SMTP_PORT=465
   SMTP_USER=you@gmail.com
   SMTP_PASS=your-16-character-app-password
   TEST_RECIPIENT=you@gmail.com
   SEND_MODE=test
   ```
5. Restart with `npm start`.

### All settings

| Variable                                           | What it does                                                       | Default             |
| -------------------------------------------------- | ------------------------------------------------------------------ | ------------------- |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | Your mail account for sending                                      | Ethereal test inbox |
| `TEST_RECIPIENT`                                   | Where test emails go                                               | `SMTP_USER`         |
| `SEND_MODE`                                        | `test` sends to you; `live` sends to the real person               | `test`              |
| `SMTP_PROBE`                                       | `on` checks mailboxes over SMTP (needs port 25 open)               | `off`               |
| `OLLAMA_URL`, `OLLAMA_MODEL`                       | Optional local AI to polish wording ([Ollama](https://ollama.com)) | off                 |

> ⚠️ Never commit `.env`. It is already in `.gitignore`.

---

## Useful commands

| Command                         | What it does                                                                                    |
| ------------------------------- | ----------------------------------------------------------------------------------------------- |
| `npm start`                     | Start the app on http://localhost:3000                                                          |
| `npm run enrich`                | Fill company descriptions, sectors and careers pages from each company's own homepage (2–3 min) |
| `npm run enrich -- --limit 30`  | Quick try on 30 companies                                                                       |
| `npm run verify -- --limit 100` | Find and check emails (pattern + mail-server check), saved to `data/email-verification.csv`     |

---

## The database

`data/startups.json` holds **415 companies and 1,899 people**. **393 startups** are in the recommendation pool.

| Source                         | What it added                                                                             |
| ------------------------------ | ----------------------------------------------------------------------------------------- |
| Hand-built from public sources | 36 startups and 76 founders, with education, past companies and a source link             |
| Talent Acquisition spreadsheet | 379 more companies and 1,823 hiring-team members, with title, LinkedIn, city and industry |
| `npm run enrich`               | Company descriptions, extra sectors and careers pages                                     |

22 companies are kept out of recommendations: staffing agencies, government bodies, consultancies and a university. They stay in the file, marked `inPool: false` with the reason.

**To re-import the spreadsheet:**

```bash
pip install openpyxl
python3 scripts/import_talent_db.py path/to/file.xlsx
```

---

## How founder emails are found

1. **Guess** 8 common patterns, such as `first@`, `first.last@` and `flast@`.
2. **Check the domain** has a mail server (an MX record), using free DNS.
3. **Optionally ask the mail server** whether the mailbox exists, without sending anything.
4. **Test a random address.** If the server accepts that too, it accepts everything (a "catch-all"), so the result can't be trusted.

Estimated cost: about **$12 per 1,000 founders**, using free checks first and a paid finder only for catch-all domains.

---

## Project structure

```
warmline/
├── server.js                  API routes
├── lib/
│   ├── extract.js             CV text → facts
│   ├── match.js               Scoring and ranking, with a reason for every point
│   ├── compose.js             Fact-only email templates
│   ├── emailfinder.js         Email patterns, MX check, SMTP check
│   ├── mailer.js              Sending (test mode → your inbox)
│   └── store.js               Outreach tracker (JSON file)
├── scripts/
│   ├── import_talent_db.py    Spreadsheet → database
│   ├── enrich.js              Company homepages → descriptions
│   └── verify-sample.js       Batch email checks
├── data/startups.json         The database
└── public/                    Frontend: index.html, styles.css, app.js
```

---

## Deploy for free (Render)

1. Push the project to GitHub.
2. On [render.com](https://render.com), choose **New → Blueprint** and pick your repo. `render.yaml` sets it up.
3. Optional: add `SMTP_*` and `TEST_RECIPIENT` under **Environment** in Render.

> On the free plan, the app sleeps when idle, so the first visit can take about a minute. The tracker resets when the app redeploys.

---

## Troubleshooting

| Problem                               | Fix                                                                             |
| ------------------------------------- | ------------------------------------------------------------------------------- |
| Page looks old after an update        | Hard refresh: **Ctrl + Shift + R**                                              |
| "Could not read text from this PDF"   | The PDF is probably a scanned image. Use **paste text instead**.                |
| A wrong fact on your passport         | Click **×** on it, or type in **+ add** and press Enter                         |
| Email lookup says "DNS lookup failed" | Check your internet connection. Some networks block DNS lookups.                |
| Send fails                            | Check the `.env` values. Gmail needs an App Password, not your normal password. |
| "Could not reach the server"          | Make sure `npm start` is still running in your terminal                         |

---

## Limits

- Hiring-team contacts have no education data, so they match on sector, city and skills.
- Company descriptions appear only after you run `npm run enrich`.
- The tracker is built for one user and stored in a local file.
- No reply detection yet: move cards to **Replied** yourself.
