/**
 * server.js — AI Website Generator Backend
 * Supports 3 modes: Prompt → Website | Figma → Website | Image → Website
 */

require("dotenv").config();
const express = require("express");
const cors = require("cors");
const path = require("path");
const multer = require("multer");
const fs = require("fs");

const { generateFromPrompt, generateFromFigma, generateFromImage } = require("./groqGenerate");
const { getFigmaDesignData } = require("./figmaMCP");
const { deployWebsite } = require("./netlifyDeploy");

const app = express();
const PORT = process.env.PORT || 3000;

// Multer — store uploaded images in memory
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB max
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith("image/")) cb(null, true);
    else cb(new Error("Only image files allowed"));
  },
});

// Session store
let session = {
  generatedHTML: null,
  deployResult: null,
  status: "idle",
  error: null,
  mode: null,
};

app.use(cors());
app.use(express.json({ limit: "20mb" }));
app.use(express.static(path.join(__dirname, "public")));

// ── GET /api/status ────────────────────────────────────────────────────────
app.get("/api/status", (req, res) => {
  res.json({
    status: session.status,
    error: session.error,
    hasHTML: !!session.generatedHTML,
    deployResult: session.deployResult,
    mode: session.mode,
  });
});

// ── POST /api/generate/prompt — Mode 1: Text Prompt → Website ─────────────
app.post("/api/generate/prompt", async (req, res) => {
  const { prompt, style, groqKey } = req.body;
  const apiKey = groqKey || process.env.GROQ_API_KEY;

  if (!prompt) return res.status(400).json({ error: "Please enter a description for your website" });
  if (!apiKey) return res.status(400).json({ error: "Missing Groq API key" });

  session.status = "generating";
  session.error = null;
  session.mode = "prompt";

  try {
    console.log(`[Server] Generating from prompt: "${prompt.slice(0, 60)}..."`);
    const html = await generateFromPrompt(prompt, style || "modern", apiKey);
    session.generatedHTML = html;
    session.status = "done";
    res.json({ success: true, message: "Website generated!", htmlLength: html.length });
  } catch (err) {
    session.status = "error";
    session.error = err.message;
    console.error("[Prompt Error]", err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── POST /api/generate/figma — Mode 2: Figma → Website ────────────────────
app.post("/api/generate/figma", async (req, res) => {
  const { fileId, figmaToken, groqKey } = req.body;
  const fToken = figmaToken || process.env.FIGMA_ACCESS_TOKEN;
  const fId    = fileId    || process.env.FIGMA_FILE_ID;
  const apiKey = groqKey   || process.env.GROQ_API_KEY;

  if (!fToken) return res.status(400).json({ error: "Missing Figma access token" });
  if (!fId)    return res.status(400).json({ error: "Missing Figma file ID" });
  if (!apiKey) return res.status(400).json({ error: "Missing Groq API key" });

  session.status = "generating";
  session.error = null;
  session.mode = "figma";

  try {
    console.log("[Server] Fetching Figma design...");
    const designData = await getFigmaDesignData(fId, fToken);
    console.log(`[Server] Got design: ${designData.fileName}`);

    const html = await generateFromFigma(designData, apiKey);
    session.generatedHTML = html;
    session.status = "done";

    res.json({
      success: true,
      message: `Generated from "${designData.fileName}"`,
      htmlLength: html.length,
      colors: designData.colors,
      frames: designData.frames.map((f) => f.name),
    });
  } catch (err) {
    session.status = "error";
    session.error = err.message;
    console.error("[Figma Error]", err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── POST /api/generate/image — Mode 3: Image → Website ────────────────────
app.post("/api/generate/image", upload.single("image"), async (req, res) => {
  const groqKey   = req.body.groqKey   || process.env.GROQ_API_KEY;
  const userPrompt = req.body.prompt   || "";

  if (!req.file) return res.status(400).json({ error: "Please upload an image" });
  if (!groqKey)  return res.status(400).json({ error: "Missing Groq API key" });

  session.status = "generating";
  session.error = null;
  session.mode = "image";

  try {
    const base64 = req.file.buffer.toString("base64");
    const mime   = req.file.mimetype;
    console.log(`[Server] Processing image: ${req.file.originalname} (${req.file.size} bytes)`);

    const html = await generateFromImage(base64, mime, userPrompt, groqKey);
    session.generatedHTML = html;
    session.status = "done";
    res.json({ success: true, message: "Website generated from image!", htmlLength: html.length });
  } catch (err) {
    session.status = "error";
    session.error = err.message;
    console.error("[Image Error]", err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── GET /api/preview — Get generated HTML ─────────────────────────────────
app.get("/api/preview", (req, res) => {
  if (!session.generatedHTML) return res.status(404).json({ error: "No HTML generated yet" });
  res.json({ html: session.generatedHTML });
});

// ── POST /api/update-html — Save edited HTML ──────────────────────────────
app.post("/api/update-html", (req, res) => {
  const { html } = req.body;
  if (!html) return res.status(400).json({ error: "No HTML provided" });
  session.generatedHTML = html;
  res.json({ success: true });
});

// ── GET /api/download — Download as HTML file ─────────────────────────────
app.get("/api/download", (req, res) => {
  if (!session.generatedHTML) return res.status(404).json({ error: "No HTML to download" });
  res.setHeader("Content-Type", "text/html");
  res.setHeader("Content-Disposition", `attachment; filename="website-${Date.now()}.html"`);
  res.send(session.generatedHTML);
});

// ── POST /api/deploy — Deploy to Netlify ──────────────────────────────────
app.post("/api/deploy", async (req, res) => {
  if (!session.generatedHTML) return res.status(400).json({ error: "No HTML to deploy" });

  const netlifyToken = req.body.netlifyToken || process.env.NETLIFY_ACCESS_TOKEN;
  const siteId       = req.body.siteId       || process.env.NETLIFY_SITE_ID || null;

  if (!netlifyToken) return res.status(400).json({ error: "Missing Netlify access token" });

  session.status = "deploying";
  try {
    const result = await deployWebsite(session.generatedHTML, netlifyToken, siteId);
    session.deployResult = result;
    session.status = "deployed";
    res.json({ success: true, url: result.url, siteId: result.siteId, deployId: result.deployId });
  } catch (err) {
    session.status = "error";
    session.error = err.message;
    console.error("[Deploy Error]", err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── POST /api/reset ────────────────────────────────────────────────────────
app.post("/api/reset", (req, res) => {
  session = { generatedHTML: null, deployResult: null, status: "idle", error: null, mode: null };
  res.json({ success: true });
});

// ── Fallback ───────────────────────────────────────────────────────────────
app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.listen(PORT, () => {
  console.log(`
╔═══════════════════════════════════════════════════╗
║   🚀 AI Website Generator v2.0                    ║
║   http://localhost:${PORT}                           ║
║                                                   ║
║   Modes: Prompt | Figma | Image → Website         ║
║   AI: Groq (llama-3.3-70b) — Free & Fast          ║
╚═══════════════════════════════════════════════════╝
  `);
});
