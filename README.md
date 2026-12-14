# Ours

A private notebook for two people. You and your wife each sign in, then share text, emoji, and photos. It is a progressive web app, so a phone can install it and open it like any other app. Notifications tell you when the other person leaves a note.

Notes live in Postgres on your server. Photos stay there too. Nothing about the notebook is public.

## Try it on this computer

If `npm install` fails with `UNABLE_TO_VERIFY_LEAF_SIGNATURE`, Node is not using a certificate Windows already trusts. In PowerShell:

```powershell
$env:NODE_OPTIONS='--use-system-ca'
npm install
```

You need Node.js 20 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:5190. The first person starts a notebook and gets an 8-character code. The second person chooses "I have a code" and joins. After two people have joined, that code stops working.

This local run keeps the database in `data/pglite` so you can try the app before the VPS is ready. Photos go in `uploads/`.

## Put it on a Hostinger VPS

You want a domain name pointed at the VPS, and HTTPS. Phones will only install the app, and only receive notifications, over HTTPS.

### 1. DNS

In the place you manage DNS (Hostinger's hPanel, or wherever the domain lives), add an A record for a hostname such as `ours.yourdomain.com`. Point it at the VPS IP address. Wait until it resolves.

### 2. Docker on the VPS

SSH into the VPS. On Ubuntu this installs Docker:

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER
```

Sign out and back in so the group change applies.

Open ports 22, 80, and 443 in the Hostinger firewall, and in `ufw` if you use it. Leave Postgres closed to the internet. Docker Compose does not publish the database port.

### 3. Copy the app up and configure it

Copy this project folder to the server, for example to `~/ours`. On the server:

```bash
cd ~/ours
cp .env.example .env
npm run vapid
```

Put the printed `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and a real `VAPID_SUBJECT` (such as `mailto:you@example.com`) into `.env`. Set `POSTGRES_PASSWORD` to a long password. Set `PUBLIC_URL` to `https://ours.yourdomain.com`.

In `nginx/ours.conf`, change `ours.example.com` to your hostname.

### 4. Start the database and the app

```bash
docker compose up -d --build
```

The app listens only on `127.0.0.1:3000`. Nginx is the public door.

### 5. Nginx and the certificate

```bash
sudo apt update
sudo apt install -y nginx certbot python3-certbot-nginx
sudo rm -f /etc/nginx/sites-enabled/default
sudo cp nginx/ours.conf /etc/nginx/sites-available/ours
sudo ln -s /etc/nginx/sites-available/ours /etc/nginx/sites-enabled/ours
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d ours.yourdomain.com
```

Use your real hostname in the certbot command. Certbot adds HTTPS to the nginx site.

Open the site, start the notebook, and send the code to your wife. On each phone, use the browser menu (or the Install section in Settings) to add Ours to the home screen. Then turn notifications on in Settings. On an iPhone, install the app first. Apple only delivers web notifications to an installed app, and only on iOS 16.4 or newer.

## Backups

From the project folder on the VPS:

```bash
docker compose exec -T db pg_dump -U ours ours > backup.sql
docker compose cp app:/app/uploads ./uploads-backup
```

Keep both files somewhere other than the VPS. `backup.sql` is the notebook. `uploads-backup` is the photos.

## Updates

Copy the new files up, then:

```bash
docker compose up -d --build
```

The database and photos live in Docker volumes, so a rebuild keeps them.

## A forgotten password

There is no email reset. On the server, with the container running:

```bash
docker compose exec app node scripts/reset-password.js you@example.com a-new-password
```

Locally, the same command is `npm run reset-password -- you@example.com a-new-password`.

## What the two of you can do

- Write notes with emoji, from the panel or from the phone keyboard
- Attach up to 6 photos (they are resized on the phone before upload)
- React to a note
- Edit or delete your own notes
- Rename the notebook and yourselves
- Install the app and get a notification when the other person shares something

The notebook checks for new notes every few seconds while it is open, so a phone that cannot use push still stays current.
