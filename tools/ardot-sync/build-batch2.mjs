// Build PUT script + apply items from full register URLs.
// pairs.json: [{key, uploadUrl, downloadUrl}, ...]
// Usage: node tools/ardot-sync/build-batch2.mjs <pairs.json> <applyOut.json>
import fs from 'node:fs';

const [, , pairsPath, applyOut] = process.argv;
const dir = 'tools/ardot-sync/out/routeA/';
const pairs = JSON.parse(fs.readFileSync(pairsPath, 'utf-8'));
const manifest = JSON.parse(fs.readFileSync(dir + 'image-node-manifest.json', 'utf-8'));
const nodesByKey = {};
for (const e of manifest) nodesByKey[e.key] = e.nodes;

const put = [], apply = [], missing = [];
for (const pr of pairs) {
  const nodes = nodesByKey[pr.key];
  if (!nodes || !nodes.length) { missing.push('NO_NODES ' + pr.key); continue; }
  // resolve file from manifest
  const ent = manifest.find((e) => e.key === pr.key);
  let file = ent.path;
  if (!file.startsWith('E:')) file = 'E:/GitRep/KingOfTheOccupiers/' + file.replace(/^E:\/GitRep\/KingOfTheOccupiers\//, '');
  put.push(`curl -sS -X PUT "${pr.uploadUrl}" -H "Content-Type: image/png" --data-binary "@${file}" -o /dev/null -w "%{http_code} ${pr.key}\\n"`);
  for (const nodeId of nodes) apply.push({ nodeId, filePath: pr.downloadUrl });
}
fs.writeFileSync(dir + 'put-batch.sh', put.join('\n') + '\n');
fs.writeFileSync(applyOut, JSON.stringify(apply, null, 2));
console.log('PUT', put.length, 'apply', apply.length);
if (missing.length) console.log(missing.join('\n'));
