// Generate curl PUT commands + upload_images apply items from register records.
// records format: [{ key, file, nodes, uploadUrl, downloadUrl }]
// Usage: node tools/ardot-sync/gen-put2.mjs <records.json> <apply-out.json>
import fs from 'node:fs';

const recordsPath = process.argv[2];
const applyOut = process.argv[3];
const recs = JSON.parse(fs.readFileSync(recordsPath, 'utf-8'));
const applyItems = [];
const putLines = [];
for (const r of recs) {
  if (!r.uploadUrl || !r.downloadUrl) { console.error('MISSING URL', r.key); continue; }
  const file = r.file.startsWith('E:') ? r.file : ('E:/GitRep/KingOfTheOccupiers/' + r.file);
  putLines.push(`curl -sS -X PUT "${r.uploadUrl}" -H "Content-Type: image/png" --data-binary "@${file}" -o /dev/null -w "%{http_code} ${r.key}\\n"`);
  for (const nodeId of r.nodes) applyItems.push({ nodeId, filePath: r.downloadUrl });
}
fs.writeFileSync('tools/ardot-sync/out/routeA/put-batch.sh', putLines.join('\n') + '\n');
fs.writeFileSync(applyOut, JSON.stringify(applyItems, null, 2));
console.log('PUT commands:', putLines.length, ' apply items:', applyItems.length);
