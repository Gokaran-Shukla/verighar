# Backend setup (Supabase)

The website works on its own in **preview mode**. Connecting a Supabase project turns on real accounts, listings, document uploads, visit requests, fraud reports and the staff verification desk. No servers to run: Supabase hosts the database, login and file storage.

## What it adds

| Feature | Page |
| --- | --- |
| Log in with mobile number + SMS code | `login.html` |
| Post a listing with documents (private storage) | `post.html` |
| My listings, visit requests, accept/decline, contact reveal after acceptance | `account.html` |
| Staff desk: verify documents, approve/reject with badge, handle fraud reports | `admin.html` |
| Real verified listings in search and on `listing.html?id=…` | `listings.html` |

## Security (enforced by the database, not the browser)

- Row-level security on every table. People only see their own listings, documents and visit requests.
- Owners can't publish their own listing or give themselves a badge. Only staff can, through a logged review function.
- A Verified badge needs the ID and ownership checks; Site Verified needs a visit date.
- The public sees live listings without the address or owner. Phone numbers are revealed to each side only after the owner accepts a visit.
- Documents sit in a private bucket; each person can write only to their own folder; staff open them through 5-minute links.
- Limits: 20 visit requests a day per person, 10 listings waiting for review per owner. Every staff action goes to an audit log.
- 27 automated tests (`tests/db/security_test.sql`) prove these rules on every push.

## One-time setup (about 30 minutes)

1. **Create the project.** Sign up at supabase.com, create a project and choose the **Mumbai (South Asia)** region so data stays in India. Save the database password somewhere safe.
2. **Create the tables.** Open **SQL Editor → New query**, paste the whole of `supabase/migrations/20261214000000_init.sql`, and click **Run**.
3. **Turn on phone login.** **Authentication → Sign In / Providers → Phone**: enable it and connect an SMS provider (Supabase supports Twilio, MessageBird, Vonage and Textlocal). Indian SMS needs DLT registration of your sender ID and message template with the provider, which takes a few days.
   While waiting, add **test phone numbers** with fixed codes on the same screen, so you can try everything without SMS.
4. **Connect the website.** In Supabase, **Project Settings → API**: copy the **Project URL** and the **anon / publishable** key. In GitHub, **Settings → Secrets and variables → Actions → Variables → New repository variable**:
   - `SUPABASE_URL` = the Project URL
   - `SUPABASE_ANON_KEY` = the anon / publishable key

   The anon key is safe to publish; the database rules protect the data. **Never use the `service_role` / secret key** — the build refuses it.
5. **Make yourself admin.** Log in once on the website with your number, then in the SQL Editor run (with your number, 91 + 10 digits):
   ```sql
   update public.profiles set role = 'admin' where phone = '91XXXXXXXXXX';
   ```
   Make your operations manager a verifier the same way with `role = 'verifier'`, or from SQL with `select public.set_user_role('<their user id>', 'verifier');` while logged in as admin.
6. **Deploy.** Merge the `backend` branch into `main` (or run the Pages workflow). The site rebuilds with the backend switched on.

## Testing locally

```bash
scripts/test-db.sh                      # database rules on any Postgres (PGHOST/PGUSER env)
npm run ci                              # site build, page checks, unit tests
# full browser flow against a simulated backend:
SUPABASE_URL=http://localhost:54321 SUPABASE_ANON_KEY=test-anon-key-1234567890 npm run build
node tests/e2e/mock-backend.mjs 54321 & node scripts/serve.mjs 8091 &
python3 tests/e2e/flow_test.py
```

## Not yet included (next steps)

- **DigiLocker e-KYC and selfie match** through a licensed KYC partner (the `kyc` field is ready; staff tick ID checks manually for now).
- **In-app camera with GPS stamps** for listing photos.
- Masked calling, SMS/WhatsApp notifications, escrow payments.
- Automatic deletion of documents after verification (staff can delete today; schedule a cleanup job before launch).
- Professional security review before real Aadhaar or property documents go live.
