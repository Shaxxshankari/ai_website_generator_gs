/**
 * netlifyDeploy.js — Deploy to Netlify via REST API
 */

const fs = require("fs");
const path = require("path");
const archiver = require("archiver");
const fetch = require("node-fetch");
const os = require("os");

const NETLIFY_API = "https://api.netlify.com/api/v1";

function createZipBuffer(htmlContent) {
  return new Promise((resolve, reject) => {
    const tmpDir = os.tmpdir();
    const htmlPath = path.join(tmpDir, `site-${Date.now()}.html`);
    const zipPath = path.join(tmpDir, `site-${Date.now()}.zip`);
    fs.writeFileSync(htmlPath, htmlContent, "utf-8");
    const output = fs.createWriteStream(zipPath);
    const archive = archiver("zip", { zlib: { level: 9 } });
    output.on("close", () => {
      const buffer = fs.readFileSync(zipPath);
      try { fs.unlinkSync(htmlPath); fs.unlinkSync(zipPath); } catch (_) {}
      resolve(buffer);
    });
    archive.on("error", reject);
    archive.pipe(output);
    archive.file(htmlPath, { name: "index.html" });
    archive.finalize();
  });
}

async function createSite(token) {
  const res = await fetch(`${NETLIFY_API}/sites`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ name: `ai-website-${Date.now()}` }),
  });
  if (!res.ok) {
    const err = await res.text();
    if (res.status === 401) throw new Error("Invalid Netlify token. Get yours at app.netlify.com/user/applications");
    throw new Error(`Failed to create site: ${res.status} — ${err}`);
  }
  return await res.json();
}

async function deployZip(siteId, token, zipBuffer) {
  const res = await fetch(`${NETLIFY_API}/sites/${siteId}/deploys`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/zip" },
    body: zipBuffer,
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Deploy failed: ${res.status} — ${err}`);
  }
  return await res.json();
}

async function waitForDeploy(deployId, token, maxWait = 120000) {
  const start = Date.now();
  while (Date.now() - start < maxWait) {
    const res = await fetch(`${NETLIFY_API}/deploys/${deployId}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const deploy = await res.json();
    if (deploy.state === "ready") return deploy.ssl_url || deploy.url;
    if (deploy.state === "error") throw new Error(`Deploy error: ${deploy.error_message}`);
    await new Promise((r) => setTimeout(r, 3000));
  }
  throw new Error("Deploy timed out. Check Netlify dashboard.");
}

async function deployWebsite(htmlContent, token, siteId) {
  const zipBuffer = await createZipBuffer(htmlContent);
  if (!siteId) {
    const site = await createSite(token);
    siteId = site.id;
  }
  const deploy = await deployZip(siteId, token, zipBuffer);
  const url = await waitForDeploy(deploy.id, token);
  return { siteId, deployId: deploy.id, url };
}

module.exports = { deployWebsite };
