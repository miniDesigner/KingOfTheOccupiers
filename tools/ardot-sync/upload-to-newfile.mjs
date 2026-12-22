// Upload all deploy_select assets into the new Ardot file so that
// imageHash references become resolvable in the user's local client.
// Phase 1: register each asset -> print JSON lines {key, path, contentType, uploadUrl, downloadUrl}
// The shell script performs the PUT; then phase 2 applies via upload_images.
import fs from 'node:fs';

// This file is a helper; the actual register calls are made by the agent
// through the MCP tool. Here we only prepare the ordered task list.
const manifest = JSON.parse(
  fs.readFileSync('tools/ardot-sync/out/routeA/upload-manifest.json', 'utf-8')
);
const ext = (p) => (p.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg');
for (const m of manifest) {
  console.log(JSON.stringify({ key: m.key, path: m.path, contentType: ext(m.path), sha1: m.sha1 }));
}
