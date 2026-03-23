# ⚡ AI Website Generator v2.0

Generate complete websites in 3 ways using **Groq AI (free & fast)**:

| Mode | Input | Output |
|------|-------|--------|
| ✍️ **Prompt** | Describe your website in text | Full HTML website |
| 🎨 **Figma** | Paste your Figma file ID | Website from your design |
| 🖼️ **Image** | Upload a screenshot/design | Website matching the image |

---

## 🚀 Setup (2 minutes)

```bash
# 1. Install
npm install

# 2. Copy env file
cp .env.example .env

# 3. Start
npm start

# 4. Open browser
http://localhost:3000
```

---

## 🔑 Get Your Free Groq API Key

1. Go to **https://console.groq.com**
2. Sign up (free, no credit card)
3. Create API key → starts with `gsk_`
4. Paste it in the UI

**Limits:** 14,400 requests/day — basically unlimited for personal use.

---

## 📁 Project Files

```
ai-website-generator/
├── server.js          ← Express backend
├── groqGenerate.js    ← Groq AI (all 3 modes)
├── figmaMCP.js        ← Figma API
├── netlifyDeploy.js   ← Netlify deployment
├── public/
│   └── index.html     ← Full frontend UI
├── .env.example
└── package.json
```
