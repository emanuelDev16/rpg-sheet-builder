import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPrintDocumentTitle,
  DEFAULT_PAPER_PRINT_STYLE,
  getActiveTabSectionLabel,
  getTabLabelsForSystem,
  isValidPaperPrintStyle,
  type PaperPrintStyle,
  persistPaperPrintStyle,
  printActiveSheetView,
  readStoredPaperPrintStyle,
} from './printSheet';
import {
  adjustSheetHumanityStains,
  adjustV5WillpowerDamage,
  createCyberpunkPreset,
  createDnd5ePreset,
  createWorldOfDarknessSheet,
  createWorldOfDarknessV5Sheet,
} from './sheetModel.ts';
import { generateSingleFilePureHtml } from './pureHtmlExporter.ts';

test('getTabLabelsForSystem and getActiveTabSectionLabel match system and active tab', () => {
  assert.deepEqual(getTabLabelsForSystem('wod'), {
    tab1: '/01 ATRIBUTOS & COMBATE',
    tab2: '/02 DISCIPLINAS & NOTAS',
    tab3: '/03 XP & MELHORIAS',
  });
  assert.equal(getActiveTabSectionLabel('dnd5e', 'magias'), '/02 MAGIAS & NOTAS');
  assert.equal(getActiveTabSectionLabel('dnd5e', 'magias', 'en'), '/02 SPELLS & NOTES');
  assert.equal(getActiveTabSectionLabel('blank', 'geral'), '/01 FICHA PRINCIPAL');
  assert.equal(getActiveTabSectionLabel('wod', 'xp'), '/03 XP & MELHORIAS');
});

test('buildPrintDocumentTitle produces a clean OS-safe PDF filename title', () => {
  const wod = createWorldOfDarknessSheet();
  const title = buildPrintDocumentTitle(wod, 'geral');
  assert.equal(title, 'GRID_SHEET-JULIAN_CROSS_NEONATE_VENTRUE-01_ATRIBUTOS_COMBATE');

  const titleEn = buildPrintDocumentTitle(wod, 'geral', 'en');
  assert.equal(titleEn, 'GRID_SHEET-JULIAN_CROSS_NEONATE_VENTRUE-01_ATTRIBUTES_COMBAT');

  const dnd = createDnd5ePreset();
  const xpTitle = buildPrintDocumentTitle(dnd, 'xp');
  assert.equal(xpTitle, 'GRID_SHEET-LYRA_VANCE_ELDRITCH_KNIGHT_LV_5-03_XP_MELHORIAS');
});

test('printActiveSheetView sets PDF title, invokes print, and restores previous title on afterprint', () => {
  const wod = createWorldOfDarknessSheet();
  const mockDoc = { title: 'GRID//SHEET' };
  const listeners: Record<string, Array<() => void>> = {};
  let printed = false;
  let titleDuringPrint = '';

  const mockWin = {
    print: () => {
      printed = true;
      titleDuringPrint = mockDoc.title;
    },
    addEventListener: (event: string, cb: () => void) => {
      listeners[event] = listeners[event] || [];
      listeners[event].push(cb);
    },
    removeEventListener: (event: string, cb: () => void) => {
      listeners[event] = (listeners[event] || []).filter((fn) => fn !== cb);
    },
    setTimeout: (() => 0) as unknown as typeof window.setTimeout,
  };

  const result = printActiveSheetView(wod, 'magias', { doc: mockDoc, win: mockWin });
  assert.equal(result.ok, true);
  assert.equal(printed, true);
  assert.equal(titleDuringPrint, 'GRID_SHEET-JULIAN_CROSS_NEONATE_VENTRUE-02_DISCIPLINAS_NOTAS');
  assert.equal(mockDoc.title, titleDuringPrint);

  // Simulate browser afterprint event
  for (const cb of listeners['afterprint'] || []) cb();
  assert.equal(mockDoc.title, 'GRID//SHEET');

  const enResult = printActiveSheetView(wod, 'magias', { doc: mockDoc, win: mockWin, lang: 'en' });
  assert.equal(enResult.ok, true);
  assert.equal(enResult.documentTitle, 'GRID_SHEET-JULIAN_CROSS_NEONATE_VENTRUE-02_DISCIPLINES_NOTES');
});

test('generateSingleFilePureHtml renders full V5 parity: DotRating, stains, Willpower V5 IMPAIRED, Blood Potency, touchstones, meritsFlaws, havens, and print CSS', () => {
  let v5 = createWorldOfDarknessV5Sheet();
  v5 = adjustSheetHumanityStains(v5, 2).sheet;
  // Set Blood Potency to 3 and add a skill specialty hint
  v5 = {
    ...v5,
    cards: v5.cards.map((card) => {
      if (card.id === 'card_identidade') {
        return {
          ...card,
          fields: card.fields.map((f) =>
            f.id === 'f_blood_potency'
              ? { id: 'f_blood_potency', key: 'blood_potency', label: 'BLOOD_POTENCY', kind: 'number' as const, value: 3, max: 10 }
              : f,
          ),
        };
      }
      if (card.id === 'card_skills') {
        return {
          ...card,
          fields: card.fields.map((f) =>
            f.key === 'subterfuge' ? { ...f, hint: 'Seduction', rollSpecialty: true } : f,
          ),
        };
      }
      return card;
    }),
  };
  // Composure 3 + Resolve 2 = max 5 Willpower -> fill 1 aggravated + 4 superficial => IMPAIRED (-2)
  v5 = adjustV5WillpowerDamage(v5, 'aggravated', 1);
  v5 = adjustV5WillpowerDamage(v5, 'superficial', 4);

  const html = generateSingleFilePureHtml(v5, 'pt-BR');

  assert.match(html, /●/);
  assert.match(html, /○/);
  assert.match(html, /data-testid="pure-html-v5-bp"/);
  assert.match(html, /POTÊNCIA DE SANGUE · NV 3/);
  assert.match(html, /SEVERIDADE 3/);
  assert.match(html, /data-testid="pure-html-v5-humanity"/);
  assert.match(html, /7 \/ 10 · 2 MANCHAS/);
  assert.match(html, /data-testid="pure-html-v5-willpower"/);
  assert.match(html, /IMPAIRED \(-2\)/);
  assert.match(html, /Seduction/);
  assert.match(html, /data-testid="pure-html-touchstones"/);
  assert.match(html, /Mateo Voss/);
  assert.match(html, /data-testid="pure-html-merits-flaws"/);
  assert.match(html, /\+2 QUALIDADES · -1 DEFEITOS/);
  assert.match(html, /data-testid="pure-html-havens"/);
  assert.match(html, /Harbor Sub-Vault/);
  assert.match(html, /Saída Secreta/);
  assert.match(html, /@media print/);
  assert.match(html, /break-inside:\s*avoid/);
});

test('generateSingleFilePureHtml renders V20 3x3 attributes, Blood Pool, Virtues, meritsFlaws, havens, and keeps non-WoD presets clean', () => {
  const v20 = createWorldOfDarknessSheet();
  const v20Html = generateSingleFilePureHtml(v20, 'en');

  assert.match(v20Html, /wod-attr-grid-3x3/);
  assert.match(v20Html, /data-testid="pure-html-v20-health"/);
  assert.match(v20Html, /data-testid="pure-html-v20-blood-pool"/);
  assert.match(v20Html, /data-testid="pure-html-v20-virtues"/);
  assert.match(v20Html, /data-testid="pure-html-merits-flaws"/);
  assert.match(v20Html, /data-testid="pure-html-havens"/);
  assert.doesNotMatch(v20Html, /data-testid="pure-html-touchstones"/);
  assert.doesNotMatch(v20Html, /data-testid="pure-html-v5-bp"/);

  const dndHtml = generateSingleFilePureHtml(createDnd5ePreset(), 'en');
  assert.doesNotMatch(dndHtml, /data-testid="pure-html-v5-bp"/);
  assert.doesNotMatch(dndHtml, /data-testid="pure-html-touchstones"/);
  assert.doesNotMatch(dndHtml, /data-testid="pure-html-v20-blood-pool"/);
});

test('generateSingleFilePureHtml escapes XSS payloads across touchstones, meritsFlaws, havens, and WoD identity fields while preserving CSP', () => {
  const imgXss = '<img src=x onerror=alert(1)>';
  const scriptXss = '</script><script>alert(1)</script>';
  const base = createWorldOfDarknessV5Sheet();

  const tainted = {
    ...base,
    cards: base.cards.map((card) =>
      card.id === 'card_identidade'
        ? {
            ...card,
            fields: card.fields.map((f) => {
              if (f.key === 'clan_bane') return { ...f, value: imgXss };
              if (f.key === 'clan_compulsion') return { ...f, value: scriptXss };
              if (f.key === 'predator_type') return { ...f, value: imgXss };
              if (f.key === 'concept') return { ...f, value: scriptXss };
              if (f.key === 'sire') return { ...f, value: imgXss };
              if (f.key === 'chronicle') return { ...f, value: scriptXss };
              return f;
            }),
          }
        : card,
    ),
    touchstones: [
      {
        id: 'ts_xss',
        conviction: imgXss,
        touchstone: scriptXss,
        notes: `${imgXss} ${scriptXss}`,
      },
    ],
    meritsFlaws: [
      {
        id: 'mf_xss',
        kind: 'flaw' as const,
        name: imgXss,
        rating: 2,
        notes: scriptXss,
      },
    ],
    havens: [
      {
        id: 'hv_xss',
        name: scriptXss,
        location: imgXss,
        rating: 3,
        traits: [imgXss, scriptXss],
        notes: imgXss,
      },
    ],
  };

  const html = generateSingleFilePureHtml(tainted, 'en');

  assert.equal(
    html.includes(
      '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src https: data:; font-src https: data:;" />',
    ),
    true,
  );
  assert.equal(html.includes('<img src=x onerror=alert(1)>'), false);
  assert.equal(html.includes('<script>alert(1)</script>'), false);
  assert.equal(html.includes('&lt;img src=x onerror=alert(1)&gt;'), true);
  assert.equal(html.includes('&lt;/script&gt;&lt;script&gt;alert(1)&lt;/script&gt;'), true);
  assert.equal(html.includes('\\u003c/script\\u003e\\u003cscript\\u003ealert(1)\\u003c/script\\u003e'), true);
});

test('generateSingleFilePureHtml renders multi-page A4 paper sheets across all tabs for V5, V20, D&D 5e, and Cyberpunk', () => {
  const v5Base = createWorldOfDarknessV5Sheet();
  const v5Custom = {
    ...v5Base,
    cards: [
      ...v5Base.cards,
      {
        id: 'card_custom_all_tabs',
        tab: 'xp' as const,
        code: '//CUSTOM_XP',
        title: 'Aliados Extras',
        colSpan: 1 as const,
        fields: [{ id: 'f_aliado_ext', key: 'aliado_ext', label: 'Contato Porto', kind: 'text' as const, value: 'Cap. Helena' }],
      },
    ],
  };
  const v5Html = generateSingleFilePureHtml(v5Custom, 'pt-BR');
  assert.match(v5Html, /data-paper-layout="wod-v5"/);
  assert.match(v5Html, /data-paper-page="1"/);
  assert.match(v5Html, /data-paper-page="2"/);
  assert.match(v5Html, /@page\s*\{\s*size:\s*A4 portrait;\s*margin:\s*7mm;/);
  assert.match(v5Html, /break-after:\s*page/);
  assert.match(v5Html, /VAMPIRO · A MÁSCARA/);
  assert.match(v5Html, /Elysium meeting confirmed/);
  assert.match(v5Html, /Aliados Extras/);
  assert.match(v5Html, /Cap\. Helena/);
  assert.doesNotMatch(v5Html, /<input\b/i);
  assert.doesNotMatch(v5Html, /\/\/ID_CRÔNICA/);
  assert.doesNotMatch(v5Html, /print-only-header/);
  assert.doesNotMatch(v5Html, /CARGA:\s*0\s*KG/);

  const v20Html = generateSingleFilePureHtml(createWorldOfDarknessSheet(), 'en');
  assert.match(v20Html, /data-paper-layout="wod-v20"/);
  assert.match(v20Html, /data-paper-page="1"/);
  assert.match(v20Html, /data-paper-page="2"/);
  assert.match(v20Html, /Talents/);
  assert.match(v20Html, /Knowledges/);
  assert.match(v20Html, /-5/);
  assert.doesNotMatch(v20Html, /<input\b/i);
  const v20Main = v20Html.match(/<main[\s\S]*?<\/main>/)?.[0] ?? '';
  assert.doesNotMatch(v20Main, /\/\/CHRONICLE_ID/);

  const dnd = createDnd5ePreset();
  const dndHtml = generateSingleFilePureHtml(dnd, 'en');
  assert.match(dndHtml, /data-paper-layout="dnd5e"/);
  assert.match(dndHtml, /data-paper-page="1"/);
  assert.match(dndHtml, /data-paper-page="2"/);
  assert.match(dndHtml, /data-paper-page="3"/);
  assert.match(dndHtml, /SPELL SAVE DC/);
  assert.doesNotMatch(dndHtml, /<input\b/i);

  // D&D 5e dnd5eState parity + XSS escaping + CSP preservation
  const dndXss = {
    ...dnd,
    cards: dnd.cards.map((c) =>
      c.id === 'card_identidade'
        ? {
            ...c,
            fields: c.fields.map((f) =>
              f.key === 'class_race' ? { ...f, value: '<img src=x onerror=alert(1)>' } : f,
            ),
          }
        : c.id === 'card_notas'
          ? {
              ...c,
              fields: c.fields.map((f) =>
                f.key === 'notas_campanha' ? { ...f, value: '</script><script>alert(1)</script>' } : f,
              ),
            }
          : c,
    ),
    dnd5eState: {
      ...dnd.dnd5eState!,
      tempHp: 9,
      deathSaves: { successes: 2, failures: 1 },
      skillProficiencies: { ...dnd.dnd5eState!.skillProficiencies, perception: 'expertise' as const },
    },
  };
  const dndXssHtml = generateSingleFilePureHtml(dndXss, 'pt-BR');
  assert.match(
    dndXssHtml,
    /<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src https: data:; font-src https: data:;" \/>/,
  );
  assert.doesNotMatch(dndXssHtml, /<img src=x onerror=alert\(1\)>/);
  assert.doesNotMatch(dndXssHtml, /<script>alert\(1\)<\/script>/);
  assert.match(dndXssHtml, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(dndXssHtml, /&lt;\/script&gt;&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(dndXssHtml, /◎/);
  assert.match(dndXssHtml, /<strong>9<\/strong>/);
  assert.match(dndXssHtml, /paper-death-circle is-filled/);

  const dndMartialHtml = generateSingleFilePureHtml(
    { ...dnd, cards: dnd.cards.filter((c) => c.id !== 'card_arcano' && c.id !== 'card_grimorio') },
    'en',
  );
  assert.match(dndMartialHtml, /data-paper-page="2"/);
  assert.doesNotMatch(dndMartialHtml, /data-paper-page="3"/);

  const cyberHtml = generateSingleFilePureHtml(createCyberpunkPreset(), 'pt-BR');
  assert.match(cyberHtml, /data-paper-layout="cyberpunk"/);
  assert.match(cyberHtml, /class="paper-page paper-layout--cyberpunk"/);
  const cyberPresetMain = cyberHtml.match(/<main[\s\S]*?<\/main>/)?.[0] ?? '';
  assert.doesNotMatch(cyberPresetMain, /paper-layout--generic/);
  assert.match(cyberHtml, /data-paper-page="1"/);
  assert.match(cyberHtml, /data-paper-page="2"/);
  assert.doesNotMatch(cyberHtml, /<input\b/i);
});

test('generateSingleFilePureHtml renders Cyberpunk NET//RUNNER 2-page A4 dossier with full XSS/CSP protection', () => {
  const baseCyber = createCyberpunkPreset();
  const xssImg = '<img src=x onerror=alert(1)>';
  const xssScript = '</script><script>alert(1)</script>';
  const cyberSheet = {
    ...baseCyber,
    cards: [
      ...baseCyber.cards.map((card) =>
        card.id === 'card_identidade'
          ? {
              ...card,
              fields: [
                ...card.fields,
                { id: 'f_handle', key: 'handle', label: 'Handle', kind: 'text' as const, value: `ZERO_K ${xssImg}` },
              ],
            }
          : card.id === 'card_notas'
            ? {
                ...card,
                fields: card.fields.map((f) =>
                  f.kind === 'text' ? { ...f, value: `${f.value} ${xssScript}` } : f,
                ),
              }
            : card,
      ),
      {
        id: 'card_skills',
        tab: 'geral' as const,
        code: '//PERÍCIAS',
        title: 'PERÍCIAS',
        colSpan: 1 as const,
        fields: [
          { id: 'f_sk_handgun', key: 'handgun', label: 'Armas Curtas', kind: 'number' as const, value: 6 },
          { id: 'f_sk_stealth', key: 'stealth', label: 'Furtividade', kind: 'number' as const, value: 4 },
        ],
      },
      {
        id: 'card_cp_extra',
        tab: 'xp' as const,
        code: '//DECK',
        title: 'Hardware Extra',
        colSpan: 2 as const,
        fields: [{ id: 'f_deck', key: 'deck', label: 'Cyberdeck', kind: 'text' as const, value: 'Raven Microcyb' }],
      },
    ],
    cyberpunkState: {
      armor: { head: { sp: 7, maxSp: 11 }, body: { sp: 9, maxSp: 11 } },
      humanity: { current: 24, max: 60, baseEmp: 6 },
      weapons: [
        {
          id: 'wpn_xss',
          name: `Pistola Pesada ${xssImg}`,
          skillKey: 'handgun',
          damageFormula: `3d6 ${xssScript}`,
          rof: 2,
          ammoCurrent: 5,
          ammoMax: 8,
          notes: `Smartlink ${xssImg}`,
        },
      ],
      cyberware: [
        {
          id: 'cw_xss',
          name: `Interface Neural ${xssScript}`,
          slot: `neural ${xssImg}`,
          humanityLoss: 14,
          notes: `Link direto ${xssScript}`,
        },
      ],
      criticalInjuries: [
        { id: 'inj_1', name: `Braço Quebrado ${xssImg}`, effect: `-2 ${xssScript}`, treated: false },
        { id: 'inj_2', name: 'Costela Trincada', effect: '-1 movimento', treated: true },
      ],
    },
  };

  const html = generateSingleFilePureHtml(cyberSheet, 'pt-BR');
  assert.match(html, /data-paper-layout="cyberpunk"/);
  assert.match(html, /class="paper-page paper-layout--cyberpunk"/);
  const cyberMain = html.match(/<main[\s\S]*?<\/main>/)?.[0] ?? '';
  assert.doesNotMatch(cyberMain, /paper-layout--generic/);
  assert.match(html, /data-paper-page="1"/);
  assert.match(html, /data-paper-page="2"/);
  assert.match(html, /\/\/ NET\/\/RUNNER_DOSSIER/);
  assert.match(html, /SP CABEÇA/);
  assert.match(html, /7\/11/);
  assert.match(html, /SP CORPO/);
  assert.match(html, /9\/11/);
  assert.match(html, /5\/8/);
  assert.match(html, /ATIVO/);
  assert.match(html, /TRATADO/);
  assert.match(html, /Raven Microcyb/);
  assert.match(html, /@page cyberpunk\s*\{\s*size:\s*A4 portrait;\s*margin:\s*8mm;\s*\}/);
  assert.match(html, /\.paper-layout--cyberpunk\[data-paper-page="1"\]\s*\{[^}]*min-height:\s*279mm[^}]*overflow:\s*visible/);
  assert.match(html, /data-print-style="classic-bw"\]\s*\.paper-cp-badge--alert/);
  assert.match(html, /data-print-style="minimal"\]\s*\.paper-cp-badge--alert/);
  assert.match(html, /break-inside:\s*avoid/);
  assert.match(html, /color-scheme:\s*light/);
  assert.match(html, /print-color-adjust:\s*exact/);
  assert.doesNotMatch(html, /PYSIDE6|QSS/i);
  assert.doesNotMatch(html, /<input\b/i);

  assert.match(
    html,
    /<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src https: data:; font-src https: data:;" \/>/,
  );
  assert.doesNotMatch(html, /<img src=x onerror=alert\(1\)>/);
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(html, /&lt;\/script&gt;&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  const embedded = html.match(/<script type="application\/json" id="gridsheet-data">([\s\S]*?)<\/script>/);
  assert.ok(embedded);
  assert.doesNotMatch(embedded[1], /<\/script|[<>]/i);
  assert.doesNotThrow(() => JSON.parse(embedded[1]));
});

test('buildPrintDocumentTitle prioritizes real character name over NOVO PERSONAGEM and printActiveSheetView uses isolated iframe when DOM is available', () => {
  const v5Base = createWorldOfDarknessV5Sheet();
  const withPlaceholderRoot = {
    ...v5Base,
    characterName: 'NOVO PERSONAGEM',
    cards: v5Base.cards.map((c) =>
      c.id === 'card_identidade'
        ? {
            ...c,
            fields: c.fields.map((f) => (f.key === 'character_name' ? { ...f, value: 'Elena Moretti' } : f)),
          }
        : c,
    ),
  };

  assert.equal(
    buildPrintDocumentTitle(withPlaceholderRoot, 'geral', 'pt-BR'),
    'GRID_SHEET-Elena_Moretti-01_ATRIBUTOS_COMBATE',
  );

  let iframePrinted = false;
  let removed = false;
  const listeners: Record<string, Array<() => void>> = {};
  const fakeIframe: Record<string, unknown> = {
    style: { cssText: '' },
    tabIndex: 0,
    srcdoc: '',
    onload: null,
    onerror: null,
    setAttribute: () => {},
    remove: () => {
      removed = true;
    },
    contentWindow: {
      focus: () => {},
      print: () => {
        iframePrinted = true;
      },
      addEventListener: (ev: string, cb: () => void) => {
        listeners[ev] = listeners[ev] || [];
        listeners[ev].push(cb);
      },
      removeEventListener: (ev: string, cb: () => void) => {
        listeners[ev] = (listeners[ev] || []).filter((fn) => fn !== cb);
      },
      setTimeout: (() => 0) as unknown as typeof window.setTimeout,
    },
  };
  const fakeDoc = {
    title: 'GRID//SHEET',
    createElement: (tag: string) => {
      assert.equal(tag, 'iframe');
      return fakeIframe;
    },
    body: {
      appendChild: (node: unknown) => node,
    },
  };

  const res = printActiveSheetView(withPlaceholderRoot, 'geral', { doc: fakeDoc, lang: 'pt-BR' });
  assert.equal(res.ok, true);
  assert.equal(res.documentTitle, 'GRID_SHEET-Elena_Moretti-01_ATRIBUTOS_COMBATE');
  assert.equal(fakeDoc.title, res.documentTitle);
  assert.match(String(fakeIframe.srcdoc), /data-paper-layout="wod-v5"/);
  assert.doesNotMatch(String(fakeIframe.srcdoc), /<input\b/i);

  (fakeIframe.onload as () => void)();
  assert.equal(iframePrinted, true);
  for (const cb of listeners['afterprint'] || []) cb();
  assert.equal(removed, true);
  assert.equal(fakeDoc.title, 'GRID//SHEET');
});

test('PaperPrintStyle contract, validation, and storage fallback behavior', () => {
  assert.equal(DEFAULT_PAPER_PRINT_STYLE, 'gothic-crimson');
  assert.equal(isValidPaperPrintStyle('gothic-crimson'), true);
  assert.equal(isValidPaperPrintStyle('classic-bw'), true);
  assert.equal(isValidPaperPrintStyle('minimal'), true);
  assert.equal(isValidPaperPrintStyle('invalid'), false);
  assert.equal(isValidPaperPrintStyle(null), false);
  assert.equal(isValidPaperPrintStyle(123), false);

  // In Node environment without window/localStorage, returns fallback
  assert.equal(readStoredPaperPrintStyle(), 'gothic-crimson');
  // Should not throw in Node
  persistPaperPrintStyle('classic-bw');
});

test('generateSingleFilePureHtml supports gothic-crimson, classic-bw, and minimal while preserving CSP and escapeHtml', () => {
  const v5 = createWorldOfDarknessV5Sheet();

  // 1. Default (gothic-crimson)
  const defaultHtml = generateSingleFilePureHtml(v5, 'pt-BR');
  assert.match(defaultHtml, /data-print-style="gothic-crimson"/);
  assert.match(defaultHtml, /data-paper-layout="wod-v5"/);
  assert.match(
    defaultHtml,
    /<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src https: data:; font-src https: data:;" \/>/,
  );
  assert.match(defaultHtml, /data-print-style="classic-bw"/);
  assert.match(defaultHtml, /data-print-style="minimal"/);

  // 2. Explicit classic-bw
  const bwHtml = generateSingleFilePureHtml(v5, 'pt-BR', { printStyle: 'classic-bw' });
  assert.match(bwHtml, /data-print-style="classic-bw"/);
  assert.match(bwHtml, /data-paper-layout="wod-v5"/);
  assert.match(
    bwHtml,
    /<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src https: data:; font-src https: data:;" \/>/,
  );

  // 3. Explicit minimal
  const minimalHtml = generateSingleFilePureHtml(v5, 'pt-BR', { printStyle: 'minimal' });
  assert.match(minimalHtml, /data-print-style="minimal"/);
  assert.match(minimalHtml, /data-paper-layout="wod-v5"/);
  assert.match(
    minimalHtml,
    /<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src https: data:; font-src https: data:;" \/>/,
  );

  // 4. Invalid style fallback
  const fallbackHtml = generateSingleFilePureHtml(v5, 'pt-BR', {
    printStyle: 'invalid' as unknown as PaperPrintStyle,
  });
  assert.match(fallbackHtml, /data-print-style="gothic-crimson"/);

  // 5. Verify escapeHtml is preserved with XSS payloads
  const taintedSheet = {
    ...v5,
    touchstones: [
      {
        id: 'ts_xss_style',
        conviction: '"><script>alert(1)</script><div',
        touchstone: 'Safe Touchstone',
      },
    ],
  };
  const safeHtml = generateSingleFilePureHtml(taintedSheet, 'en', { printStyle: 'minimal' });
  assert.doesNotMatch(safeHtml, /<script>alert\(1\)<\/script>/);
  assert.match(safeHtml, /&quot;&gt;&lt;script&gt;alert\(1\)&lt;\/script&gt;&lt;div/);
});

test('printActiveSheetView forwards printStyle to iframe srcdoc', () => {
  const v5 = createWorldOfDarknessV5Sheet();
  const fakeIframe: Record<string, unknown> = {
    style: { cssText: '' },
    tabIndex: 0,
    srcdoc: '',
    onload: null,
    onerror: null,
    setAttribute: () => {},
    remove: () => {},
    contentWindow: {
      focus: () => {},
      print: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      setTimeout: (() => 0) as unknown as typeof window.setTimeout,
    },
  };
  const fakeDoc = {
    title: 'GRID//SHEET',
    createElement: () => fakeIframe,
    body: {
      appendChild: (node: unknown) => node,
    },
  };

  const res = printActiveSheetView(v5, 'geral', {
    doc: fakeDoc,
    lang: 'pt-BR',
    printStyle: 'classic-bw',
  });
  assert.equal(res.ok, true);
  assert.match(String(fakeIframe.srcdoc), /data-print-style="classic-bw"/);

  const resMinimal = printActiveSheetView(v5, 'geral', {
    doc: fakeDoc,
    lang: 'pt-BR',
    printStyle: 'minimal',
  });
  assert.equal(resMinimal.ok, true);
  assert.match(String(fakeIframe.srcdoc), /data-print-style="minimal"/);
});

test('generateSingleFilePureHtml applies calibrated A4 281mm full-page scale and bottom alignment', () => {
  const v5 = createWorldOfDarknessV5Sheet();
  const html = generateSingleFilePureHtml(v5, 'pt-BR');

  // Exact A4 page contract
  assert.match(html, /@page\s*\{\s*size:\s*A4 portrait;\s*margin:\s*7mm;\s*\}/);
  assert.match(html, /min-height:\s*281mm;/);
  assert.match(html, /height:\s*281mm;/);
  assert.match(html, /max-height:\s*281mm;/);
  assert.match(html, /justify-content:\s*space-between;/);

  // Scaled typography (~10%-12% increase)
  assert.match(html, /font-size:\s*8\.8pt;/);
  assert.match(html, /font-size:\s*9\.2pt;/);
  assert.match(html, /width:\s*12\.8px;\s*height:\s*12\.8px;/);

  // Bottom alignment
  assert.match(html, /\.paper-v5-bottom\s*\{[^}]*align-items:\s*stretch;/);
  assert.match(html, /\.paper-v20-bottom[^}]*align-items:\s*stretch;/);

  // V20 bottom markup
  const v20Html = generateSingleFilePureHtml(createWorldOfDarknessSheet(), 'pt-BR');
  assert.match(v20Html, /class="paper-cols-3 paper-v20-bottom"/);

  // Print media preservation
  assert.match(html, /@media print\s*\{[\s\S]*\.paper-page\[data-paper-page="1"\][\s\S]*min-height:\s*281mm !important;/);
});

test('printActiveSheetView invokes receiver-bound 60s timer and clears it idempotently on afterprint', () => {
  const wod = createWorldOfDarknessSheet();
  const listeners: Record<string, Array<() => void>> = {};
  let printed = false;
  let removed = false;
  let afterPrintCount = 0;
  let scheduledDelay: number | undefined;
  const scheduledId = { id: 42 };
  const clearedIds: unknown[] = [];

  const contentWindow: Record<string, unknown> = {
    focus: () => {},
    print: () => {
      printed = true;
    },
    addEventListener: (ev: string, cb: () => void) => {
      listeners[ev] = listeners[ev] || [];
      listeners[ev].push(cb);
    },
    removeEventListener: (ev: string, cb: () => void) => {
      listeners[ev] = (listeners[ev] || []).filter((fn) => fn !== cb);
    },
    setTimeout(this: unknown, _cb: () => void, delay?: number) {
      if (this !== contentWindow) {
        throw new TypeError('Illegal invocation');
      }
      scheduledDelay = delay;
      return scheduledId;
    },
    clearTimeout(this: unknown, id: unknown) {
      if (this !== contentWindow) {
        throw new TypeError('Illegal invocation');
      }
      clearedIds.push(id);
    },
  };

  const fakeIframe: Record<string, unknown> = {
    style: { cssText: '' },
    tabIndex: 0,
    srcdoc: '',
    onload: null,
    onerror: null,
    setAttribute: () => {},
    remove: () => {
      removed = true;
    },
    contentWindow,
  };
  const fakeDoc = {
    title: 'GRID//SHEET',
    createElement: () => fakeIframe,
    body: { appendChild: (node: unknown) => node },
  };

  const res = printActiveSheetView(wod, 'geral', {
    doc: fakeDoc,
    onAfterPrint: () => {
      afterPrintCount += 1;
    },
  });
  assert.equal(res.ok, true);

  (fakeIframe.onload as () => void)();
  assert.equal(printed, true);
  assert.equal(scheduledDelay, 60_000);
  assert.equal(removed, false);
  assert.equal(fakeDoc.title, res.documentTitle);

  for (const cb of [...(listeners['afterprint'] || [])]) cb();
  assert.equal(removed, true);
  assert.equal(fakeDoc.title, 'GRID//SHEET');
  assert.equal(afterPrintCount, 1);
  assert.deepEqual(clearedIds, [scheduledId]);

  // Idempotent on duplicate cleanup triggers
  for (const cb of [...(listeners['afterprint'] || [])]) cb();
  assert.equal(afterPrintCount, 1);
  assert.deepEqual(clearedIds, [scheduledId]);
});

test('printActiveSheetView runs 60s fallback teardown when afterprint never fires', () => {
  const wod = createWorldOfDarknessSheet();
  const listeners: Record<string, Array<() => void>> = {};
  let removed = false;
  let afterPrintCount = 0;
  let scheduledCb: (() => void) | null = null;
  let scheduledDelay: number | undefined;
  const clearedIds: unknown[] = [];

  const contentWindow: Record<string, unknown> = {
    focus: () => {},
    print: () => {},
    addEventListener: (ev: string, cb: () => void) => {
      listeners[ev] = listeners[ev] || [];
      listeners[ev].push(cb);
    },
    removeEventListener: (ev: string, cb: () => void) => {
      listeners[ev] = (listeners[ev] || []).filter((fn) => fn !== cb);
    },
    setTimeout(this: unknown, cb: () => void, delay?: number) {
      if (this !== contentWindow) {
        throw new TypeError('Illegal invocation');
      }
      scheduledCb = cb;
      scheduledDelay = delay;
      return 99;
    },
    clearTimeout(this: unknown, id: unknown) {
      if (this !== contentWindow) {
        throw new TypeError('Illegal invocation');
      }
      clearedIds.push(id);
    },
  };

  const fakeIframe: Record<string, unknown> = {
    style: { cssText: '' },
    tabIndex: 0,
    srcdoc: '',
    onload: null,
    onerror: null,
    setAttribute: () => {},
    remove: () => {
      removed = true;
    },
    contentWindow,
  };
  const fakeDoc = {
    title: 'GRID//SHEET',
    createElement: () => fakeIframe,
    body: { appendChild: (node: unknown) => node },
  };

  const res = printActiveSheetView(wod, 'geral', {
    doc: fakeDoc,
    onAfterPrint: () => {
      afterPrintCount += 1;
    },
  });
  (fakeIframe.onload as () => void)();

  assert.equal(scheduledDelay, 60_000);
  assert.ok(scheduledCb);
  assert.equal(removed, false);
  assert.equal(fakeDoc.title, res.documentTitle);
  assert.equal(afterPrintCount, 0);

  (scheduledCb as () => void)();
  assert.equal(removed, true);
  assert.equal(fakeDoc.title, 'GRID//SHEET');
  assert.equal(afterPrintCount, 1);
  assert.deepEqual(clearedIds, [99]);

  // Late afterprint is a no-op
  for (const cb of [...(listeners['afterprint'] || [])]) cb();
  assert.equal(afterPrintCount, 1);
});

test('printActiveSheetView falls back to receiver-bound globalThis.setTimeout/clearTimeout when window omits timers', () => {
  const wod = createWorldOfDarknessSheet();
  const listeners: Record<string, Array<() => void>> = {};
  let removed = false;
  let scheduledDelay: number | undefined;
  const clearedIds: unknown[] = [];
  const tokenId = { globalTimer: true };

  const origSetTimeout = globalThis.setTimeout;
  const origClearTimeout = globalThis.clearTimeout;
  globalThis.setTimeout = function (this: unknown, _cb: (...args: unknown[]) => void, delay?: number) {
    if (this !== globalThis) {
      throw new TypeError('Illegal invocation');
    }
    scheduledDelay = delay;
    return tokenId as unknown as ReturnType<typeof setTimeout>;
  } as typeof setTimeout;
  globalThis.clearTimeout = function (this: unknown, id?: unknown) {
    if (this !== globalThis) {
      throw new TypeError('Illegal invocation');
    }
    clearedIds.push(id);
  } as typeof clearTimeout;

  try {
    const fakeIframe: Record<string, unknown> = {
      style: { cssText: '' },
      tabIndex: 0,
      srcdoc: '',
      onload: null,
      onerror: null,
      setAttribute: () => {},
      remove: () => {
        removed = true;
      },
      contentWindow: {
        focus: () => {},
        print: () => {},
        addEventListener: (ev: string, cb: () => void) => {
          listeners[ev] = listeners[ev] || [];
          listeners[ev].push(cb);
        },
        removeEventListener: (ev: string, cb: () => void) => {
          listeners[ev] = (listeners[ev] || []).filter((fn) => fn !== cb);
        },
      },
    };
    const fakeDoc = {
      title: 'GRID//SHEET',
      createElement: () => fakeIframe,
      body: { appendChild: (node: unknown) => node },
    };

    const res = printActiveSheetView(wod, 'geral', { doc: fakeDoc });
    (fakeIframe.onload as () => void)();

    assert.equal(scheduledDelay, 60_000);
    assert.equal(removed, false);
    assert.equal(fakeDoc.title, res.documentTitle);

    for (const cb of [...(listeners['afterprint'] || [])]) cb();
    assert.equal(removed, true);
    assert.equal(fakeDoc.title, 'GRID//SHEET');
    assert.deepEqual(clearedIds, [tokenId]);
  } finally {
    globalThis.setTimeout = origSetTimeout;
    globalThis.clearTimeout = origClearTimeout;
  }
});

test('generateSingleFilePureHtml renders dedicated A4 SVG Relationship Map page when populated and omits when empty', () => {
  const v5Base = createWorldOfDarknessV5Sheet();
  const v5EmptyHtml = generateSingleFilePureHtml(
    { ...v5Base, relationshipMap: { nodes: [], edges: [] } },
    'pt-BR',
  );
  assert.doesNotMatch(v5EmptyHtml, /data-paper-page="3"/);
  assert.doesNotMatch(v5EmptyHtml, /data-testid="pure-html-relationship-map"/);

  const v20EmptyHtml = generateSingleFilePureHtml(createWorldOfDarknessSheet(), 'en');
  assert.doesNotMatch(v20EmptyHtml, /data-paper-page="3"/);
  assert.doesNotMatch(v20EmptyHtml, /data-testid="pure-html-relationship-map"/);

  const populatedMap = {
    nodes: [
      { id: 'n_pc', label: 'Julian Cross', kind: 'pc' as const, role: 'Neonate Ventrue', notes: 'Controla o distrito financeiro.', x: 500, y: 350 },
      { id: 'n_ally', label: 'Helena Vance', kind: 'ally' as const, role: 'Arcontisa', notes: 'Protege o refúgio sul.', x: 240, y: 180 },
      { id: 'n_rival', label: 'Marcus Vane', kind: 'rival' as const, role: 'Primógeno Toreador', notes: 'Disputa influência no Elysium.', x: 760, y: 220 },
    ],
    edges: [
      { id: 'e_bond', sourceId: 'n_pc', targetId: 'n_ally', label: 'Pacto Antigo', tone: 'bond' as const, directional: false },
      { id: 'e_neutral', sourceId: 'n_ally', targetId: 'n_rival', label: 'Trégua Fria', tone: 'neutral' as const, directional: false },
      { id: 'e_strain', sourceId: 'n_pc', targetId: 'n_rival', label: 'Desconfiança', tone: 'strain' as const, directional: true },
      { id: 'e_hostile', sourceId: 'n_rival', targetId: 'n_pc', label: 'Vendeta', tone: 'hostile' as const, directional: true },
    ],
  };

  for (const printStyle of ['gothic-crimson', 'classic-bw', 'minimal'] as const) {
    const v5Html = generateSingleFilePureHtml({ ...v5Base, relationshipMap: populatedMap }, 'pt-BR', { printStyle });
    assert.match(v5Html, /data-paper-page="3"/);
    assert.match(v5Html, /data-testid="pure-html-relationship-map"/);
    assert.match(v5Html, /<svg[^>]*viewBox="0 0 1000 700"/);
    assert.match(v5Html, /stroke-dasharray="10 6"/);
    assert.match(v5Html, /stroke-dasharray="3 5"/);
    assert.match(v5Html, /paper-relmap-edge--hostile/);
    assert.match(v5Html, /Julian Cross/);
    assert.match(v5Html, /Arcontisa/);
    assert.match(v5Html, /Disputa influência no Elysium\./);
    assert.match(v5Html, /Pacto Antigo/);
    assert.match(v5Html, /Vendeta/);
    assert.match(v5Html, /3 \/ 3/);
  }

  const v20Html = generateSingleFilePureHtml({ ...createWorldOfDarknessSheet(), relationshipMap: populatedMap }, 'en');
  assert.match(v20Html, /data-paper-page="3"/);
  assert.match(v20Html, /data-testid="pure-html-relationship-map"/);
  assert.match(v20Html, /data-testid="pure-html-relmap-svg"/);
  assert.match(v20Html, /data-testid="pure-html-relmap-legend"/);

  // Border coordinates [1000, 0] map into safe viewBox inset [76..924, 28..672] so 148x52 node boxes never clip
  const borderHtml = generateSingleFilePureHtml(
    {
      ...v5Base,
      relationshipMap: {
        nodes: [{ id: 'n_edge', label: 'Borda Leste', kind: 'contact', x: 1000, y: 0 }],
        edges: [],
      },
    },
    'pt-BR',
  );
  assert.match(borderHtml, /transform="translate\(924, 28\)"/);
});
