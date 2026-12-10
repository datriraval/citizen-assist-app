# Deploying Citizen Assist India

## FASTEST PATH (about 30 minutes): free Render + free Brevo email
Good for getting a working public link quickly (demo / submission). Caveats: the free plan sleeps after ~15 min of no
visits (first load then takes 30-60 s) and its disk is erased on every restart/redeploy, so accounts created earlier disappear.

1. **Brevo (email):** sign up free at brevo.com -> *SMTP & API* -> *API keys* -> generate a key (copy it).
   Then *Senders* -> add the email you want codes to come FROM -> click the verification link/code Brevo sends to that address.
2. **GitHub:** put the project folder's CONTENTS in a new repo (GitHub Desktop: File -> Add Local Repository -> Publish).
3. **Render:** New -> Web Service -> connect the repo. Runtime **Node**, Build `npm ci`, Start `npm start`, Instance **Free**.
4. **Environment variables** (Render -> Environment):
   `NODE_ENV=production`, `NODE_VERSION=20`, `JWT_SECRET=<openssl rand -hex 32>`, `FILE_KEY=<openssl rand -hex 32>`,
   `ADMIN_KEY=<any long secret>`, `BREVO_API_KEY=<key from step 1>`, `BREVO_SENDER=<the verified sender email>`,
   `APP_NAME=Citizen Assist India`.
5. **Create Web Service**, wait for "Live", open `https://YOUR-NAME.onrender.com`, register with a real email, and the code arrives.
Full detail, troubleshooting and the permanent (paid, persistent-disk) setups follow below.

## Read this first (applies to every host)
1. **It needs a persistent disk.** The app stores its database, encrypted document uploads, generated keys and the editable
   scheme catalogue in `DATA_DIR` (`/data` in the Docker image). Hosts with an ephemeral disk (e.g. a free web service) erase
   all of it on every restart/redeploy – every user account would disappear.
2. **Email/SMS must be configured, or nobody can log in.** In production the app refuses to send an OTP rather than fake one.
   Either `BREVO_API_KEY` + `BREVO_SENDER` (HTTPS API, works on every host) or `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`,
   `MAIL_FROM` (see `.env.example`). Many free hosts block SMTP ports, so Brevo's API is the safer choice there.
3. **Secrets come from environment variables, never from git.** `.env` is git-ignored. Set `JWT_SECRET`, `FILE_KEY`, `ADMIN_KEY`
   (long random strings). If `FILE_KEY` is lost, stored documents can no longer be decrypted – back up `/data`.
4. **HTTPS only.** All three routes below give you HTTPS. Never run the login page over plain http on the internet.

---------------------------------------------------------------------------------------------------

## Option A – Render (easiest, no server to manage)
1. Put the project on GitHub (from the project folder):
   ```bash
   git init && git add . && git commit -m "Citizen Assist India"
   # create an empty repo on github.com, then:
   git remote add origin https://github.com/YOUR-NAME/citizen-assist-india.git
   git branch -M main && git push -u origin main
   ```
2. On https://render.com: **New → Blueprint** → choose the repo. It reads `render.yaml`.
3. Fill the prompted values: `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`, `APP_HOST` (your `xxx.onrender.com` name). `JWT_SECRET`,
   `FILE_KEY`, `ADMIN_KEY` are generated for you – open the service → **Environment** to read `ADMIN_KEY`.
4. Click **Apply**. The first build takes a few minutes. Then open the URL and run the checks at the bottom.

`render.yaml` uses a paid plan because a persistent disk is only available on paid plans (check Render's current pricing).
The free plan works for a throw-away demo only, because it loses data on restart.

## Option B – Fly.io (Mumbai region, small volume)
```bash
brew install flyctl && fly auth login
fly launch --no-deploy --copy-config        # keep the provided fly.toml; change the app name to something unique
fly volumes create data --size 1 --region bom
fly secrets set JWT_SECRET=$(openssl rand -hex 32) FILE_KEY=$(openssl rand -hex 32) ADMIN_KEY=$(openssl rand -hex 16) \
  SMTP_HOST=smtp.gmail.com SMTP_PORT=465 SMTP_USER=you@gmail.com SMTP_PASS=app-password \
  MAIL_FROM="Citizen Assist India <you@gmail.com>" APP_HOST=your-app.fly.dev
fly deploy
```
Print `ADMIN_KEY` before you set it (or set your own) – secrets can't be read back.

## Option C – Your own server (VPS: Ubuntu 22.04/24.04)
```bash
# 1) Docker
curl -fsSL https://get.docker.com | sh
# 2) get the code onto the server (git clone or scp), then create .env from .env.example and fill it in
docker build -t citizen-assist .
docker run -d --name citizen-assist --restart=always -p 127.0.0.1:3000:3000 \
  -v citizen-data:/data --env-file .env citizen-assist
# 3) HTTPS with nginx + Let's Encrypt (point your domain's DNS A record at the server first)
sudo apt install -y nginx certbot python3-certbot-nginx
sudo cp deploy/nginx.conf /etc/nginx/sites-available/citizen-assist   # edit the domain
sudo ln -s /etc/nginx/sites-available/citizen-assist /etc/nginx/sites-enabled/ && sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d your-domain.com
```
Without Docker: `npm ci --omit=dev`, then `pm2 start deploy/ecosystem.config.js` (set the env vars in your shell or `.env`).

---------------------------------------------------------------------------------------------------

## Adding SMS OTP (in addition to email)
Set `SMS_PROVIDER` plus that provider's keys (see `.env.example`), redeploy, and `/api/health` will show `"otpSms":true`.
* **Sign-up:** if the user enters a mobile number and SMS is configured, the code goes to the mobile first; if SMS fails and an email was
  also entered, it falls back to the email. Login with *OTP* works with either a mobile number or an email.
* **India rule (DLT):** commercial SMS to Indian numbers must go through a DLT-registered sender ID and approved template. MSG91 requires
  you to supply that template ID (registration can take days). Fast2SMS' "OTP route" is the quick option for small projects (it may need a
  small wallet recharge and account/website verification first). Twilio trial only texts numbers you have verified in the Twilio console,
  and messages from unregistered senders to Indian numbers may be blocked by carriers.

## After it is live – 5-minute check
1. `https://YOUR-URL/api/health` shows `{"ok":true,… "schemes":3414,"otpEmail":true}`. If `otpEmail` is `false`, SMTP vars are missing.
2. Register with a real email address → the code arrives (check spam the first time) → you land on the profile setup.
3. Open a scheme → Verify documents → upload a JPG → it saves; Document Vault shows it.
4. Menu → Administration → enter `ADMIN_KEY` → "Email OTP: Configured".
5. Switch to हिन्दी / ગુજરાતી and check the pages translate.

## Email & SMS in real use
* **Email:** Gmail with an app password works for small volumes (it has a daily sending cap of a few hundred messages). For more
  users use Brevo, SendGrid or AWS SES with your own domain, and set up SPF/DKIM so codes don't land in spam.
* **SMS (India):** needs a DLT-registered sender and an approved OTP template (the SMS provider guides you). Set `SMS_PROVIDER`
  and its keys, and `APP_HOST` so Android can auto-fill the code.
* **Document text reading (OCR):** installs with `npm ci` (optional dependency). Add `OCR_LANGS=eng+hin+guj` for Indian scripts;
  the language data downloads on first use, so the server needs outbound internet.

## Operating it
* **Backups:** copy the whole `/data` folder regularly (it contains `app.db`, `uploads/`, and the generated keys if you didn't set them).
  Safe database copy while running: `sqlite3 /data/app.db ".backup '/data/backup.db'"`.
* **Updating the app:** push to GitHub (Render redeploys automatically) / `fly deploy` / rebuild the Docker image. Data on `/data` is kept.
* **Updating the scheme catalogue:** the first start copies `schemes.json` to `/data/schemes.json`, which is where Administration edits are
  saved. To load a newly imported catalogue, delete `/data/schemes.json` and restart (this discards edits made in the admin page).
* **Logs:** Render → Logs, `fly logs`, or `docker logs -f citizen-assist`.
* **Scaling:** SQLite on one disk means one instance. That comfortably handles thousands of users; beyond that, move to Postgres.
