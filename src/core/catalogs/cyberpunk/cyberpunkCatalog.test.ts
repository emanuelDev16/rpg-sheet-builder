import test from 'node:test';
import assert from 'node:assert/strict';
import { createCyberpunkPreset, validateSheetPayload } from '../../sheetModel.ts';
import { matchesCatalogFilters, matchesCatalogQuery, normalizeCatalogText } from '../../systems/catalogTypes.ts';
import type { SystemCatalogItem } from '../../systems/catalogTypes.ts';
import { getSystemAdapter } from '../../systems/registry.ts';
import {
  CYBERPUNK_CYBERWARE_SLOTS,
  CYBERPUNK_GEAR_CATEGORIES,
  CYBERPUNK_WEAPON_CATEGORIES,
  buildCyberpunkCatalog,
  catalogItemToCyberpunkCyberware,
  catalogItemToCyberpunkGearRow,
  catalogItemToCyberpunkWeapon,
} from './index.ts';

const LANGS = ['pt-BR', 'en', 'es'] as const;

test('buildCyberpunkCatalog returns memoized IP-safe sections, unique IDs, and schema-valid ranges', () => {
  const cat = buildCyberpunkCatalog();
  assert.equal(cat, buildCyberpunkCatalog());
  assert.equal(cat.systemId, 'cyberpunk');
  assert.deepEqual(cat.sections.map((s) => s.id), ['cyberware', 'weapons', 'programs_gear']);
  assert.deepEqual(cat.sections.map((s) => s.items.length), [20, 18, 18]);

  const globalIds = new Set<string>();
  for (const sec of cat.sections) {
    const namesByLang: Record<(typeof LANGS)[number], Set<string>> = { 'pt-BR': new Set(), en: new Set(), es: new Set() };
    for (const item of sec.items) {
      assert.match(item.id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      assert.ok(item.id.length <= 64);
      assert.equal(globalIds.has(item.id), false, `duplicate id: ${item.id}`);
      globalIds.add(item.id);
      assert.equal(item.sectionId, sec.id);
      assert.equal(Boolean(item.badges?.includes(item.costLabel?.en ?? '')), false, `duplicate costLabel/badge on ${item.id}`);

      for (const lang of LANGS) {
        const name = item.name[lang].trim();
        const summary = item.summary[lang].trim();
        assert.ok(name.length >= 1 && name.length <= 120, `invalid name.${lang} on ${item.id}`);
        assert.ok(summary.length >= 1 && summary.length <= 500, `invalid summary.${lang} on ${item.id}`);
        const norm = normalizeCatalogText(name);
        assert.equal(namesByLang[lang].has(norm), false, `duplicate name.${lang} in ${sec.id}: ${name}`);
        namesByLang[lang].add(norm);
      }

      if (sec.id === 'cyberware') {
        const slot = item.meta?.slot;
        const hl = item.meta?.humanityLoss;
        assert.ok(typeof slot === 'string' && (CYBERPUNK_CYBERWARE_SLOTS as readonly string[]).includes(slot));
        assert.ok(slot.length >= 1 && slot.length <= 64);
        assert.ok(typeof hl === 'number' && Number.isInteger(hl) && hl >= 0 && hl <= 30);
      } else if (sec.id === 'weapons') {
        const catVal = item.meta?.category;
        const skillKey = item.meta?.skillKey;
        const dmg = item.meta?.damageFormula;
        const rof = item.meta?.rof;
        const ammoMax = item.meta?.ammoMax;
        assert.ok(typeof catVal === 'string' && (CYBERPUNK_WEAPON_CATEGORIES as readonly string[]).includes(catVal));
        assert.ok(typeof skillKey === 'string' && skillKey.length >= 1 && skillKey.length <= 64);
        assert.ok(typeof dmg === 'string' && dmg.length >= 1 && dmg.length <= 64);
        assert.ok(typeof rof === 'number' && Number.isInteger(rof) && rof >= 1 && rof <= 4);
        assert.ok(typeof ammoMax === 'number' && Number.isInteger(ammoMax) && ammoMax >= 0 && ammoMax <= 999);
      } else {
        const catVal = item.meta?.category;
        const tag = item.meta?.tag;
        assert.ok(typeof catVal === 'string' && (CYBERPUNK_GEAR_CATEGORIES as readonly string[]).includes(catVal));
        assert.ok(typeof tag === 'string' && tag.trim().length > 0 && tag.length <= 120);
      }
    }
  }
});

test('Cyberpunk catalog filterGroups and multilingual search match every category/slot', () => {
  const cat = buildCyberpunkCatalog();
  const [cyberwareSec, weaponsSec, gearSec] = cat.sections;

  assert.deepEqual(cyberwareSec?.filterGroups?.map((g) => g.id), ['slot']);
  for (const slot of CYBERPUNK_CYBERWARE_SLOTS) {
    assert.equal(cyberwareSec!.items.filter((i) => matchesCatalogFilters(i, { slot })).length, 4);
  }

  assert.deepEqual(weaponsSec?.filterGroups?.map((g) => g.id), ['category']);
  for (const category of CYBERPUNK_WEAPON_CATEGORIES) {
    assert.ok(weaponsSec!.items.filter((i) => matchesCatalogFilters(i, { category })).length >= 3);
  }

  assert.deepEqual(gearSec?.filterGroups?.map((g) => g.id), ['category']);
  for (const category of CYBERPUNK_GEAR_CATEGORIES) {
    assert.ok(gearSec!.items.filter((i) => matchesCatalogFilters(i, { category })).length >= 3);
  }

  assert.ok(cyberwareSec!.items.some((i) => i.id === 'cw-neural-reflex' && matchesCatalogQuery(i, normalizeCatalogText('Acelerador'))));
  assert.ok(weaponsSec!.items.some((i) => i.id === 'wpn-rifle-assault' && matchesCatalogQuery(i, normalizeCatalogText('Fusil de Asalto'))));
  assert.ok(gearSec!.items.some((i) => i.id === 'prg-ice-breaker' && matchesCatalogQuery(i, normalizeCatalogText('Ice-Breaker'))));
});

test('Cyberpunk pure mappers produce schema-valid payloads across all languages and handle untrusted inputs', async () => {
  const adapter = getSystemAdapter(createCyberpunkPreset());
  assert.equal(typeof adapter.loadCatalog, 'function');
  const cat = await adapter.loadCatalog!();

  const cwItems = cat.sections[0]!.items;
  const wpnItems = cat.sections[1]!.items;
  const gearItems = cat.sections[2]!.items;

  const baseSheet = createCyberpunkPreset();
  const mappedCw = catalogItemToCyberpunkCyberware(cwItems[0]!, 'pt-BR');
  const mappedWpn = catalogItemToCyberpunkWeapon(wpnItems[0]!, 'pt-BR');
  const checkSheet = {
    ...baseSheet,
    cyberpunkState: {
      ...baseSheet.cyberpunkState!,
      cyberware: [...baseSheet.cyberpunkState!.cyberware, { id: 'cw_cat_1', ...mappedCw }],
      weapons: [...baseSheet.cyberpunkState!.weapons, { id: 'wpn_cat_1', ...mappedWpn }],
    },
  };
  const validation = validateSheetPayload(checkSheet);
  assert.equal(validation.valid, true, validation.errors.join('; '));

  for (const lang of LANGS) {
    for (const cw of cwItems) {
      const p = catalogItemToCyberpunkCyberware(cw, lang);
      assert.equal(p.name, cw.name[lang]);
      assert.equal(p.slot, cw.meta?.slot);
      assert.equal(p.humanityLoss, cw.meta?.humanityLoss);
      assert.equal(p.notes, cw.summary[lang]);
    }
    for (const wpn of wpnItems) {
      const p = catalogItemToCyberpunkWeapon(wpn, lang);
      assert.equal(p.name, wpn.name[lang]);
      assert.equal(p.skillKey, wpn.meta?.skillKey);
      assert.equal(p.damageFormula, wpn.meta?.damageFormula);
      assert.equal(p.rof, wpn.meta?.rof);
      assert.equal(p.ammoMax, wpn.meta?.ammoMax);
      assert.equal(p.ammoCurrent, p.ammoMax);
      assert.equal(p.notes, wpn.summary[lang]);
    }
    for (const gear of gearItems) {
      const row = catalogItemToCyberpunkGearRow(gear, lang);
      assert.equal(row.col1, gear.name[lang]);
      assert.equal(row.col2, gear.meta?.tag);
    }
  }

  const hostile = { toString() { throw new Error('must not coerce'); } } as unknown as string;
  const untrustedItem: SystemCatalogItem = {
    id: 'bad-item',
    sectionId: 'weapons',
    name: { 'pt-BR': hostile, en: '   ', es: 'Arma' },
    summary: { 'pt-BR': hostile, en: '', es: 'Resumen' },
    meta: Object.assign(
      Object.create({ skillKey: 'hacked', rof: 4, tag: 'PROTO_TAG' }),
      { humanityLoss: 99, rof: 99, ammoMax: -5, skillKey: hostile, damageFormula: 123 as unknown as string },
    ),
  };

  assert.deepEqual(catalogItemToCyberpunkWeapon(untrustedItem, 'pt-BR'), {
    name: 'Sidearm',
    skillKey: 'handgun',
    damageFormula: '2d6',
    rof: 4,
    ammoCurrent: 0,
    ammoMax: 0,
  });
  assert.deepEqual(catalogItemToCyberpunkCyberware(untrustedItem, 'en'), {
    name: 'Cyberware',
    slot: 'neural',
    humanityLoss: 30,
  });
  assert.deepEqual(catalogItemToCyberpunkGearRow(untrustedItem, 'es'), {
    col1: 'Arma',
    col2: 'Resumen',
  });
});
