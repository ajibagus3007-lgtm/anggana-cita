import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { MEMORY_CATEGORIES } from '../apps/backend/src/memory/memory-service.mjs';

/**
 * Normalizes category-grouped initial-profile JSON into flat bootstrap items,
 * skipping unfilled entries (empty value).
 */
export function parseKnowledgePack(packJson) {
  const items = [];
  const categories = packJson?.categories || {};
  for (const cat of MEMORY_CATEGORIES) {
    const entries = Array.isArray(categories[cat]) ? categories[cat] : [];
    for (const entry of entries) {
      const val = typeof entry?.value === 'string' ? entry.value.trim() : '';
      if (!val) continue;
      const sensitivity = entry.sensitivity || 'normal';
      const aiEligible = sensitivity === 'normal'
        ? (entry.aiEligible !== undefined ? Boolean(entry.aiEligible) : true)
        : false;
      items.push({
        category: cat,
        key: String(entry.key || '').trim(),
        value: val,
        source: entry.source || 'import',
        sensitivity,
        aiEligible
      });
    }
  }
  return items;
}

export function buildImportPreview(items) {
  const byCategory = Object.fromEntries(MEMORY_CATEGORIES.map((c) => [c, 0]));
  const bySource = {};
  const bySensitivity = {};
  let aiEligibleCount = 0;

  for (const item of items) {
    byCategory[item.category] = (byCategory[item.category] || 0) + 1;
    bySource[item.source] = (bySource[item.source] || 0) + 1;
    bySensitivity[item.sensitivity] = (bySensitivity[item.sensitivity] || 0) + 1;
    if (item.aiEligible) aiEligibleCount += 1;
  }

  return {
    totalRecords: items.length,
    guaranteedStatus: 'proposed',
    byCategory,
    bySource,
    bySensitivity,
    aiEligibleCount,
    aiExcludedCount: items.length - aiEligibleCount
  };
}

async function main() {
  const args = process.argv.slice(2);
  const fileArg = args.find((a) => !a.startsWith('--')) || 'docs/knowledge-pack/initial-profile.json';
  const doImport = args.includes('--import');
  const apiUrl = process.env.BACKEND_INTERNAL_URL || 'http://127.0.0.1:3000';
  const authToken = process.env.BOOTSTRAP_USER_TOKEN || 'dev-user:tg:1325000916';

  const raw = JSON.parse(readFileSync(resolve(fileArg), 'utf8'));
  const items = parseKnowledgePack(raw);
  const preview = buildImportPreview(items);

  console.log('=== INITIAL KNOWLEDGE PACK PREVIEW ===');
  console.log(JSON.stringify(preview, null, 2));

  if (!doImport) {
    console.log('\n[PREVIEW ONLY] Tambahkan flag --import untuk mengirim proposal ke /api/v1/memories/bootstrap.');
    return;
  }
  if (items.length === 0) {
    console.log('\n[SKIP] Tidak ada record terisi untuk diimpor.');
    return;
  }

  const res = await fetch(`${apiUrl}/api/v1/memories/bootstrap`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${authToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ items })
  });
  const body = await res.json();
  if (!res.ok) {
    throw new Error(`Bootstrap import failed (${res.status}): ${JSON.stringify(body)}`);
  }
  console.log(`\n[IMPORTED] ${body.data.length} proposal dibuat dengan status '${body.status}'.`);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
