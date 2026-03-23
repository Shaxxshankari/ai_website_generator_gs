/**
 * figmaMCP.js — Figma REST API integration
 */

const axios = require("axios");
const FIGMA_BASE = "https://api.figma.com/v1";

async function fetchFigmaFile(fileId, token) {
  try {
    const { data } = await axios.get(`${FIGMA_BASE}/files/${fileId}`, {
      headers: { "X-Figma-Token": token },
      timeout: 30000,
    });
    return data;
  } catch (err) {
    if (err.response?.status === 403) throw new Error("Invalid Figma token or no access to this file.");
    if (err.response?.status === 404) throw new Error("Figma file not found. Check your File ID.");
    throw new Error(`Figma API error: ${err.message}`);
  }
}

async function fetchFigmaImages(fileId, token, nodeIds) {
  if (!nodeIds || nodeIds.length === 0) return {};
  try {
    const { data } = await axios.get(
      `${FIGMA_BASE}/images/${fileId}?ids=${nodeIds.join(",")}&format=png&scale=2`,
      { headers: { "X-Figma-Token": token }, timeout: 30000 }
    );
    return data.images || {};
  } catch (err) {
    console.warn("[Figma] Could not fetch images:", err.message);
    return {};
  }
}

function rgbToHex({ r, g, b }) {
  if (r === undefined) return "#000000";
  const h = (v) => Math.round(v * 255).toString(16).padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}`;
}

function extractNodes(node, depth = 0) {
  if (!node) return null;
  const result = { id: node.id, name: node.name, type: node.type };
  if (node.absoluteBoundingBox) result.bounds = node.absoluteBoundingBox;
  if (node.fills?.length) {
    result.fills = node.fills
      .filter((f) => f.type === "SOLID" && f.visible !== false)
      .map((f) => ({ color: rgbToHex(f.color), opacity: f.opacity ?? 1 }));
  }
  if (node.type === "TEXT" && node.style) {
    result.text = {
      content: node.characters,
      fontFamily: node.style.fontFamily,
      fontSize: node.style.fontSize,
      fontWeight: node.style.fontWeight,
      color: node.fills?.[0]?.color ? rgbToHex(node.fills[0].color) : "#000",
    };
  }
  if (node.cornerRadius) result.cornerRadius = node.cornerRadius;
  if (node.layoutMode) {
    result.layout = {
      mode: node.layoutMode,
      gap: node.itemSpacing || 0,
      padding: {
        top: node.paddingTop || 0, right: node.paddingRight || 0,
        bottom: node.paddingBottom || 0, left: node.paddingLeft || 0,
      },
    };
  }
  if (node.children && depth < 5) {
    result.children = node.children.map((c) => extractNodes(c, depth + 1)).filter(Boolean);
  }
  return result;
}

function extractColors(node, colors = new Set()) {
  if (node.fills) {
    node.fills
      .filter((f) => f.type === "SOLID" && f.visible !== false && f.color)
      .forEach((f) => colors.add(rgbToHex(f.color)));
  }
  if (node.children) node.children.forEach((c) => extractColors(c, colors));
  return [...colors];
}

function extractTexts(node, texts = []) {
  if (node.type === "TEXT" && node.characters) {
    texts.push({ content: node.characters, fontSize: node.style?.fontSize, fontWeight: node.style?.fontWeight });
  }
  if (node.children) node.children.forEach((c) => extractTexts(c, texts));
  return texts;
}

async function getFigmaDesignData(fileId, token) {
  console.log(`[Figma] Fetching file: ${fileId}`);
  const file = await fetchFigmaFile(fileId, token);
  const document = file.document;
  if (!document?.children?.length) throw new Error("Figma file has no pages.");

  const firstPage = document.children[0];
  const allChildren = firstPage.children || [];
  const frames = allChildren
    .filter((n) => ["FRAME", "COMPONENT", "GROUP"].includes(n.type))
    .slice(0, 6);
  const targetFrames = frames.length > 0 ? frames : allChildren.slice(0, 6);

  const images = await fetchFigmaImages(fileId, token, targetFrames.map((f) => f.id));

  const structuredFrames = targetFrames.map((frame) => ({
    id: frame.id,
    name: frame.name,
    imageUrl: images[frame.id] || null,
    structure: extractNodes(frame),
  }));

  const colors = extractColors(firstPage);
  const texts = extractTexts(firstPage);

  return {
    fileName: file.name,
    lastModified: file.lastModified,
    pageName: firstPage.name,
    colors: colors.slice(0, 20),
    texts: texts.slice(0, 30),
    frames: structuredFrames,
  };
}

module.exports = { getFigmaDesignData };
