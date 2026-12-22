// Build PUT script + apply items from register pairs and a reg batch.
// Usage: node tools/ardot-sync/build-batch.mjs <pairs.json> <batchIndex> <applyOut.json>
// pairs.json: [{key, obj, t, upSig, dlSig}, ...]  (t = "start;end")
import fs from 'node:fs';

const [, , pairsPath, batchIdx, applyOut] = process.argv;
const dir = 'tools/ardot-sync/out/routeA/';
const BASE = 'https://design-tmp-1258344699.cos.ap-guangzhou.myqcloud.com/tmp/presigned/714361021959371/';
const sign = (obj, t, sig) =>
  `${BASE}${obj}?sign=q-sign-algorithm%3Dsha1%26q-ak%3DAKIDVsHXijW5PUKygAPQC9RZT9ZkhPsDKCoA%26q-sign-time%3D${t.replace(';', '%3B')}%26q-key-time%3D${t.replace(';', '%3B')}%26q-header-list%3Dhost%26q-url-param-list%3D%26q-signature%3D${sig}`;

const pairs = JSON.parse(fs.readFileSync(pairsPath, 'utf-8'));
const batches = JSON.parse(fs.readFileSync(dir + 'reg-batches.json', 'utf-8'));
const batch = batches[Number(batchIdx)];
const put = [], apply = [], missing = [];
for (const pr of pairs) {
  const it = batch.find((x) => x.key === pr.key);
  if (!it) { missing.push('NO_BATCH_ITEM ' + pr.key); continue; }
  const upUrl = sign(pr.obj, pr.t, pr.upSig);
  const dlUrl = sign(pr.obj, pr.t, pr.dlSig);
  put.push(`curl -sS -X PUT "${upUrl}" -H "Content-Type: image/png" --data-binary "@${it.file}" -o /dev/null -w "%{http_code} ${pr.key}\\n"`);
  for (const nodeId of it.nodes) apply.push({ nodeId, filePath: dlUrl });
}
fs.writeFileSync(dir + 'put-batch.sh', put.join('\n') + '\n');
fs.writeFileSync(applyOut, JSON.stringify(apply, null, 2));
console.log('PUT', put.length, 'apply', apply.length);
if (missing.length) console.log(missing.join('\n'));
