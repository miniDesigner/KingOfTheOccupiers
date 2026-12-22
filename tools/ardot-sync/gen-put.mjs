// Generate curl PUT commands + upload_images apply items from register records.
// Usage: node tools/ardot-sync/gen-put.mjs <records.json> <apply-out.json>
import fs from 'node:fs';

const BASE = 'https://design-tmp-1258344699.cos.ap-guangzhou.myqcloud.com/tmp/presigned/714361021959371/';
const signUrl = (obj, t, sig) =>
  `${BASE}${obj}?sign=q-sign-algorithm%3Dsha1%26q-ak%3DAKIDVsHXijW5PUKygAPQC9RZT9ZkhPsDKCoA%26q-sign-time%3D${t.replace(';', '%3B')}%26q-key-time%3D${t.replace(';', '%3B')}%26q-header-list%3Dhost%26q-url-param-list%3D%26q-signature%3D${sig}`;

const recordsPath = process.argv[2];
const applyOut = process.argv[3];
const recs = JSON.parse(fs.readFileSync(recordsPath, 'utf-8'));
const applyItems = [];
const putLines = [];
for (const r of recs) {
  const up = signUrl(r.obj, r.t, r.upSig);
  const dl = signUrl(r.obj, r.t, r.dlSig);
  const file = 'E:/GitRep/KingOfTheOccupiers/' + r.file;
  putLines.push(`curl -sS -X PUT "${up}" -H "Content-Type: image/png" --data-binary "@${file}" -o /dev/null -w "%{http_code} ${r.key}\\n"`);
  for (const nodeId of r.nodes) applyItems.push({ nodeId, filePath: dl });
}
fs.writeFileSync('tools/ardot-sync/out/routeA/put-batch.sh', putLines.join('\n') + '\n');
fs.writeFileSync(applyOut, JSON.stringify(applyItems));
console.log('PUT commands:', putLines.length, ' apply items:', applyItems.length);
