# Safe Isolated Hostinger KVM 2 VPS Deployment (`voice-demo.velotexa.com`)

This setup is **100% isolated** from `velotexa.com`:
- **DNS:** `voice-demo.velotexa.com` → `200.97.184.216` *(already added)*
- **App folder:** `/opt/ai-voice-assistant-server`
- **Process name:** `ai-voice-assistant` (PM2)
- **Nginx config:** `/etc/nginx/sites-available/voice-demo.velotexa.com` *(never touches `velotexa.com`)*

---

## Step 1 — Push `ai-voice-assistant-server` to GitHub
Make sure `.env` is in `.gitignore` (never commit your API key), then push `ai-voice-assistant-server` to a GitHub repository.

---

## Step 2 — Run in Hostinger Browser Terminal (VPS → Terminal)

### 2.1 Install Node 22 & PM2 (skip if already installed)
```bash
node -v || (curl -fsSL https://deb.nodesource.com/setup_22.x | bash - && apt-get install -y nodejs)
which pm2 || npm install -g pm2
```

### 2.2 Clone, build, and create `.env`
```bash
git clone <YOUR_GITHUB_REPO_URL> /opt/ai-voice-assistant-server
cd /opt/ai-voice-assistant-server
npm ci
npm run build
```

Create `/opt/ai-voice-assistant-server/.env`:
```bash
cat << 'EOF' > /opt/ai-voice-assistant-server/.env
PORT=4000
CLIENT_ORIGIN=https://ai-voice-assistant-client-livid.vercel.app,http://localhost:3000
GEMINI_API_KEY=PASTE_YOUR_REAL_GEMINI_API_KEY_HERE
GEMINI_LIVE_MODEL=gemini-3.1-flash-live-preview
GEMINI_VOICE_NAME=Aoede
EOF
```

### 2.3 Start with PM2
```bash
pm2 start dist/main.js --name ai-voice-assistant --cwd /opt/ai-voice-assistant-server
pm2 save
```

Verify locally on the VPS:
```bash
curl http://127.0.0.1:4000
# Expected: Hello World!
```

### 2.4 Add isolated Nginx WebSocket reverse proxy + free SSL (`wss://`)
```bash
cat << 'EOF' > /etc/nginx/sites-available/voice-demo.velotexa.com
server {
    listen 80;
    server_name voice-demo.velotexa.com;

    location / {
        proxy_pass http://127.0.0.1:4000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
    }
}
EOF

ln -sf /etc/nginx/sites-available/voice-demo.velotexa.com /etc/nginx/sites-enabled/
nginx -t && systemctl reload nginx

# Enable free HTTPS + WSS certificate
certbot --nginx -d voice-demo.velotexa.com --non-interactive --agree-tos -m admin@velotexa.com --redirect
```

Test from your browser:
- `https://voice-demo.velotexa.com` → should show `Hello World!`
- WebSocket URL for Vercel: `wss://voice-demo.velotexa.com/ws/voice`

---

## Clean Removal Later (100% Uninstall)

Run these commands in Hostinger Browser Terminal to completely remove everything without affecting `velotexa.com`:

```bash
pm2 delete ai-voice-assistant && pm2 save
rm -rf /opt/ai-voice-assistant-server
rm -f /etc/nginx/sites-enabled/voice-demo.velotexa.com /etc/nginx/sites-available/voice-demo.velotexa.com
nginx -t && systemctl reload nginx
certbot delete --cert-name voice-demo.velotexa.com
```

Then ask me to delete the `voice-demo` DNS `A` record via Hostinger DNS MCP—not a trace left behind.
