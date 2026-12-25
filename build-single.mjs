import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

function stripModuleSyntax(src) {
  return src
    .replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];\s*$/gm, '')
    .replace(/^\s*export\s+(?=(?:async\s+)?(?:function|const|let|var|class)\b)/gm, '');
}

const html = readFileSync(join(__dirname, 'index.html'), 'utf8');
const css = readFileSync(join(__dirname, 'styles.css'), 'utf8');
const marketJs = stripModuleSyntax(readFileSync(join(__dirname, 'market.js'), 'utf8'));
const equipmentJs = stripModuleSyntax(readFileSync(join(__dirname, 'equipment.js'), 'utf8'));
const auctionsJs = stripModuleSyntax(readFileSync(join(__dirname, 'auctions.js'), 'utf8'));
const auctionSyncJs = stripModuleSyntax(readFileSync(join(__dirname, 'auction-sync.js'), 'utf8'));
const storeJs = stripModuleSyntax(readFileSync(join(__dirname, 'store.js'), 'utf8'));
const appJs = stripModuleSyntax(readFileSync(join(__dirname, 'app.js'), 'utf8'));

const bundledScript = `<script>
(function() {
'use strict';

// --- market.js ---
${marketJs}

// --- equipment.js ---
${equipmentJs}

// --- auctions.js ---
${auctionsJs}

// --- auction-sync.js ---
${auctionSyncJs}

// --- store.js ---
${storeJs}

// --- app.js ---
${appJs}
})();
</script>`;

const out = html
  .replace(/<script\s+type=["']importmap["']>[\s\S]*?<\/script>\s*/i, '')
  .replace(/<link\s+rel=["']stylesheet["']\s+href=["']styles\.css(?:\?[^"']*)?["']\s*\/?>/i, () => `<style>\n${css}\n</style>`)
  .replace(/<script\s+type=["']module["']\s+src=["']app\.js(?:\?[^"']*)?["']><\/script>/i, () => bundledScript);

const outPath = join(__dirname, 'floor-farm-tracker.html');
writeFileSync(outPath, out, 'utf8');
console.log(`Built single-file bundle: ${outPath} (${Buffer.byteLength(out, 'utf8')} bytes)`);
