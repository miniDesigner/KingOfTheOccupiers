// Emit PUT commands + chunked apply files from full-URL pairs.
// pairs.json: [{key, uploadUrl, downloadUrl}, ...]
// Reads todo-nodes.json to pick only still-pending nodes for each key.
// Usage: node tools/ardot-sync/emit-apply.mjs <pairs.json> <tag>
import fs from 'node:fs';
const [, , pairsPath, tag] = process.argv;
const dir = 'tools/ardot-sync/out/routeA/';
const pairs = JSON.parse(fs.readFileSync(pairsPath, 'utf-8'));
const todo = JSON.parse(fs.readFileSync(dir + 'todo-nodes.json', 'utf-8'));
const manifest = JSON.parse(fs.readFileSync(dir + 'image-node-manifest.json', 'utf-8'));
const nodesByKey = {}, pathByKey = {};
for (const t of todo) nodesByKey[t.key] = t.nodes;
for (const e of manifest) pathByKey[e.key] = e.path;

const put = [], apply = [];
for (const pr of pairs) {
  const nodes = nodesByKey[pr.key] || [];
  if (!nodes.length) { console.log('SKIP (no todo nodes)', pr.key); continue; }
  let file = pathByKey[pr.key] || '';
  if (!file.startsWith('E:')) file = 'E:/GitRep/KingOfTheOccupiers/' + file;
  put.push(`curl -sS -X PUT "${pr.uploadUrl}" -H "Content-Type: image/png" --data-binary "@${file}" -o /dev/null -w "%{http_code} ${pr.key}\\n"`);
  for (const nodeId of nodes) apply.push({ nodeId, filePath: pr.downloadUrl });
}
fs.writeFileSync(dir + `put-${tag}.sh`, put.join('\n') + '\n');
// chunk apply into files of 10
const chunks = [];
for (let i = 0; i < apply.length; i += 10) chunks.push(apply.slice(i, i + 10));
chunks.forEach((c, i) => fs.writeFileSync(dir + `apply-${tag}-${i}.json`, JSON.stringify(c, null, 2)));
console.log('PUT', put.length, 'apply', apply.length, 'applyChunks', chunks.length);
