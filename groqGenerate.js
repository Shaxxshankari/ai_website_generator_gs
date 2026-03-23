/**
 * groqGenerate.js
 * Uses Groq API (free) with llama-3.3-70b to generate websites.
 * Groq is extremely fast (~500 tokens/sec) with 14,400 req/day free.
 */

const axios = require("axios");

const GROQ_API_URL = "https://api.groq.com/openai/v1/chat/completions";

// Models in priority order (all free on Groq)
const GROQ_MODELS = [
  "llama-3.3-70b-versatile",   // best quality
  "llama-3.1-70b-versatile",   // fallback
  "llama3-70b-8192",            // older fallback
  "mixtral-8x7b-32768",         // fast fallback
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── Build prompt for TEXT / PROMPT mode ───────────────────────────────────
function buildPromptFromText(userPrompt, style = "modern") {
  return `You are an expert frontend developer and UI/UX designer.

Create a complete, beautiful, production-ready website based on this description:
"${userPrompt}"

Style preference: ${style}

Requirements:
1. Single HTML file with ALL CSS embedded in <style> tag
2. Pure HTML + CSS + vanilla JS only — NO frameworks, NO CDN links
3. Fully responsive (mobile + tablet + desktop)
4. Professional navigation bar with smooth scroll
5. Beautiful hero section with compelling headline
6. At least 4 content sections relevant to the description
7. Footer with links
8. Smooth animations and hover effects
9. Modern color scheme with gradients
10. Clean typography using system fonts

RETURN ONLY the raw HTML. Start with exactly: <!DOCTYPE html>
No explanation. No markdown. No code fences.`;
}

// ── Build prompt for FIGMA mode ────────────────────────────────────────────
function buildPromptFromFigma(designData) {
  const { fileName, colors, texts, frames } = designData;

  const colorList = colors.slice(0, 12).join(", ");
  const textSamples = texts
    .slice(0, 20)
    .map((t) => `"${t.content}"`)
    .join(", ");
  const frameDescriptions = frames
    .map((f) => {
      const bounds = f.structure?.bounds;
      const size = bounds
        ? `${Math.round(bounds.width)}x${Math.round(bounds.height)}px`
        : "";
      return `- "${f.name}" ${size}`;
    })
    .join("\n");

  const structureJson = JSON.stringify(
    frames.map((f) => ({ name: f.name, structure: f.structure })),
    null,
    2
  ).slice(0, 6000);

  return `You are an expert frontend developer. Convert this Figma design into a complete website.

Project: ${fileName}
Colors: ${colorList}
Text content: ${textSamples}
Sections:
${frameDescriptions}

Design structure:
${structureJson}

Requirements:
1. Single HTML file with ALL CSS in <style> tag
2. Use EXACT colors from the palette: ${colorList}
3. Use the actual text content found above
4. Each Figma frame = one <section> in the page
5. Pure HTML + CSS + JS — NO external libraries
6. Responsive (mobile + desktop)
7. Smooth scroll navigation
8. Professional hover effects and transitions
9. Footer section

RETURN ONLY raw HTML starting with <!DOCTYPE html>
No explanation. No markdown. No code fences.`;
}

// ── Build prompt for IMAGE mode ────────────────────────────────────────────
function buildPromptFromImageDescription(description, userPrompt = "") {
  return `You are an expert frontend developer.

A user uploaded a screenshot/image of a website design. Here is what the image shows:
${description}

${userPrompt ? `Additional instructions from user: "${userPrompt}"` : ""}

Recreate this design as a complete, working HTML website.

Requirements:
1. Single HTML file with ALL CSS in <style> tag
2. Pure HTML + CSS + vanilla JS — NO frameworks, NO CDN links
3. Match the layout, colors, and style from the image description
4. Fully responsive
5. Professional navigation and footer
6. Smooth animations and hover effects

RETURN ONLY raw HTML starting with <!DOCTYPE html>
No explanation. No markdown. No code fences.`;
}

// ── Call Groq API ──────────────────────────────────────────────────────────
async function callGroq(prompt, apiKey) {
  let lastError = null;

  for (const model of GROQ_MODELS) {
    console.log(`[Groq] Trying model: ${model}`);

    try {
      const { data } = await axios.post(
        GROQ_API_URL,
        {
          model,
          messages: [{ role: "user", content: prompt }],
          temperature: 0.4,
          max_tokens: 8192,
          stream: false,
        },
        {
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
          },
          timeout: 120000,
        }
      );

      const text = data?.choices?.[0]?.message?.content || "";
      console.log(`[Groq] ✓ Success with ${model} — ${text.length} chars`);
      return text;

    } catch (err) {
      const status = err.response?.status;
      const errMsg = err.response?.data?.error?.message || err.message;

      if (status === 401) {
        throw new Error("Invalid Groq API key. Get a free key at console.groq.com");
      }
      if (status === 429) {
        // Rate limited — wait and retry
        const waitMs = 62000;
        console.log(`[Groq] Rate limited on ${model}. Waiting 62s...`);
        await sleep(waitMs);
        // retry same model
        try {
          const { data } = await axios.post(
            GROQ_API_URL,
            {
              model,
              messages: [{ role: "user", content: prompt }],
              temperature: 0.4,
              max_tokens: 8192,
            },
            {
              headers: {
                Authorization: `Bearer ${apiKey}`,
                "Content-Type": "application/json",
              },
              timeout: 120000,
            }
          );
          const text = data?.choices?.[0]?.message?.content || "";
          return text;
        } catch (retryErr) {
          lastError = retryErr;
          continue;
        }
      }
      if (status === 404 || status === 400) {
        console.warn(`[Groq] Model ${model} unavailable, trying next...`);
        lastError = new Error(errMsg);
        continue;
      }

      lastError = err;
      console.warn(`[Groq] ${model} failed: ${errMsg}`);
      continue;
    }
  }

  throw new Error(
    `All Groq models failed. Last error: ${lastError?.message}. ` +
    `Check your API key at console.groq.com`
  );
}

// ── Parse and clean HTML from response ────────────────────────────────────
function parseHTML(rawText) {
  let html = (rawText || "").trim();
  // Strip markdown fences
  html = html.replace(/^```[\w]*\n?/i, "").replace(/```\s*$/i, "").trim();
  // Find DOCTYPE
  const idx = html.toLowerCase().indexOf("<!doctype html");
  if (idx > 0) html = html.slice(idx);
  if (!html.toLowerCase().startsWith("<!doctype html")) {
    throw new Error("AI did not return valid HTML. Please try again.");
  }
  return html;
}

// ── Describe an image using Groq vision (if supported) ────────────────────
async function describeImage(base64Image, mimeType, apiKey) {
  // Use llama-3.2-vision for image understanding
  try {
    const { data } = await axios.post(
      GROQ_API_URL,
      {
        model: "meta-llama/llama-4-scout-17b-16e-instruct",
        messages: [
          {
            role: "user",
            content: [
              {
                type: "image_url",
                image_url: { url: `data:${mimeType};base64,${base64Image}` },
              },
              {
                type: "text",
                text: "Describe this website design in detail: layout, colors, sections, typography, content, navigation structure. Be very specific about what you see.",
              },
            ],
          },
        ],
        temperature: 0.3,
        max_tokens: 2048,
      },
      {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        timeout: 60000,
      }
    );
    return data?.choices?.[0]?.message?.content || "A modern website design";
  } catch (err) {
    console.warn("[Groq Vision] Could not analyze image:", err.message);
    return "A modern, professional website design with clean layout";
  }
}

// ── Main exports ───────────────────────────────────────────────────────────
async function generateFromPrompt(userPrompt, style, apiKey) {
  const prompt = buildPromptFromText(userPrompt, style);
  const rawText = await callGroq(prompt, apiKey);
  return parseHTML(rawText);
}

async function generateFromFigma(designData, apiKey) {
  const prompt = buildPromptFromFigma(designData);
  const rawText = await callGroq(prompt, apiKey);
  return parseHTML(rawText);
}

async function generateFromImage(base64Image, mimeType, userPrompt, apiKey) {
  console.log("[Groq] Analyzing image...");
  const description = await describeImage(base64Image, mimeType, apiKey);
  console.log("[Groq] Image described, generating website...");
  const prompt = buildPromptFromImageDescription(description, userPrompt);
  const rawText = await callGroq(prompt, apiKey);
  return parseHTML(rawText);
}

module.exports = { generateFromPrompt, generateFromFigma, generateFromImage };
