// Run:  npm run check-links          -> checks the hand-curated schemes' official links
//       npm run check-links -- --all -> checks every imported scheme too (3,000+ requests, ~1 per 400 ms)
const all = process.argv.includes('--all');
const s = require('../schemes.json').schemes.filter(x => all || x.source !== 'csv');
(async () => {
  let bad = 0;
  for (const x of s) {
    try { const r = await fetch(x.link, { method: 'GET', redirect: 'follow', signal: AbortSignal.timeout(15000) }); if (!r.ok) bad++; console.log(r.ok ? 'OK  ' : 'FAIL', r.status, x.id, x.link); }
    catch (e) { bad++; console.log('FAIL', 'ERR', x.id, x.link, e.message); }
    if (all) await new Promise(r => setTimeout(r, 400));
  }
  console.log(`\nChecked ${s.length} links, ${bad} problem(s).`);
})();
