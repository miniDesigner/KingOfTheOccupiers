import fs from 'node:fs';

const pairs = JSON.parse(fs.readFileSync(
  'E:/GitRep/KingOfTheOccupiers/tools/ardot-sync/out/routeA/nav-pairs.json',
  'utf-8',
));
const lines = pairs.map((p) => (
  `curl -X PUT '${p.uploadUrl}' -H 'Content-Type: image/png' --data-binary '@${p.file.replace(/\\/g, '/')}'`
));
fs.writeFileSync(
  'E:/GitRep/KingOfTheOccupiers/tools/ardot-sync/out/routeA/put-nav.sh',
  `${lines.join('\n')}\n`,
  'utf-8',
);
console.log(`generated ${lines.length} PUT commands`);
