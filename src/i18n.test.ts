import { describe, expect, it } from 'vitest';
import { formatDnd5eEntryBadge } from './components/dnd5e/Dnd5eProgressionWorkspace';
import {
  EN,
  ES,
  getTranslations,
  normalizeLanguage,
  PT_BR,
  translate,
} from './core/i18n';
import {
  localizeCardTag,
  localizeCardTitle,
  localizeFieldLabel,
  localizeFieldRollLabel,
  localizeTableColumn,
} from './core/presetI18n';

describe('Strict i18n dictionary parity & fallback', () => {
  it('enforces exact key parity and non-empty values across pt-BR, en, and es', () => {
    const ptKeys = Object.keys(PT_BR).sort();
    const enKeys = Object.keys(EN).sort();
    const esKeys = Object.keys(ES).sort();

    expect(enKeys).toEqual(ptKeys);
    expect(esKeys).toEqual(ptKeys);

    for (const key of ptKeys as Array<keyof typeof PT_BR>) {
      expect(PT_BR[key].trim().length, `Empty PT_BR value for ${key}`).toBeGreaterThan(0);
      expect(EN[key].trim().length, `Empty EN value for ${key}`).toBeGreaterThan(0);
      expect(ES[key].trim().length, `Empty ES value for ${key}`).toBeGreaterThan(0);
    }
  });

  it('normalizes regional locale codes safely with pt -> pt-BR fallback', () => {
    expect(normalizeLanguage('pt')).toBe('pt-BR');
    expect(normalizeLanguage('pt-PT')).toBe('pt-BR');
    expect(normalizeLanguage('pt_BR')).toBe('pt-BR');
    expect(normalizeLanguage('en-US')).toBe('en');
    expect(normalizeLanguage('es-419')).toBe('es');
    expect(normalizeLanguage('fr-FR')).toBe('pt-BR');
    expect(normalizeLanguage('')).toBe('pt-BR');
    expect(normalizeLanguage(null)).toBe('pt-BR');
  });

  it('provides localized component strings and interpolation across languages', () => {
    expect(translate('pt-BR', 'theme.light')).toBe('CLARO');
    expect(translate('en', 'theme.light')).toBe('LIGHT');
    expect(translate('es', 'theme.dark')).toBe('OSCURO');

    expect(translate('pt-BR', 'home.themeBadge')).toBe('GRID//SHEET · TEMA');
    expect(translate('en', 'home.themeBadge')).toBe('GRID//SHEET · THEME');
    expect(translate('pt-BR', 'home.createFirstSheet')).toBe('CRIAR PRIMEIRA FICHA');
    expect(translate('en', 'home.createFirstSheet')).toBe('CREATE FIRST SHEET');
    expect(translate('es', 'home.createFirstSheet')).toBe('CREAR PRIMERA HOJA');

    expect(translate('pt-BR', 'statusBar.mobileRulesBtn')).toBe('// REGRAS');
    expect(translate('en', 'statusBar.mobileRulesBtn')).toBe('// RULES');
    expect(translate('es', 'statusBar.mobileRulesBtn')).toBe('// REGLAS');

    expect(translate('pt-BR', 'topBar.pdfStyleGothic')).toBe('Gótico Bordô');
    expect(translate('en', 'topBar.pdfStyleGothic')).toBe('Gothic Crimson');
    expect(translate('es', 'topBar.pdfStyleGothic')).toBe('Gótico Burdeos');
    expect(translate('pt-BR', 'topBar.pdfStyleClassic')).toBe('Clássico P&B');
    expect(translate('en', 'topBar.pdfStyleClassic')).toBe('Classic B&W');
    expect(translate('es', 'topBar.pdfStyleClassic')).toBe('Clásico B&N');
    expect(translate('pt-BR', 'topBar.pdfStyleMinimal')).toBe('Minimalista');
    expect(translate('en', 'topBar.pdfStyleMinimal')).toBe('Minimalist');
    expect(translate('es', 'topBar.pdfStyleMinimal')).toBe('Minimalista');
    expect(translate('pt-BR', 'topBar.menuLabel')).toBe('MENU');
    expect(translate('en', 'topBar.menuLabel')).toBe('MENU');
    expect(translate('es', 'topBar.menuLabel')).toBe('MENÚ');
    expect(translate('pt-BR', 'topBar.diceAnimationLabel')).toBe('ANIMAÇÃO DE DADOS');
    expect(translate('en', 'topBar.diceAnimationLabel')).toBe('DICE ANIMATION');
    expect(translate('es', 'topBar.diceAnimationLabel')).toBe('ANIMACIÓN DE DADOS');

    expect(translate('en', 'xp.insufficientBadge', { missing: 5 })).toBe('NEED 5 XP');
    expect(translate('es', 'xp.catalogCount', { possible: 3, total: 10 })).toBe(
      '3 COMPRABLES · 10 TOTAL',
    );

    const ptBundle = getTranslations('pt-BR');
    expect(ptBundle.customBuilder.t('customBuilder.starterHeading')).toBe('TEMPLATE INICIAL');
    const enBundle = getTranslations('en');
    expect(enBundle.cards.t('cards.guided.addFirstField')).toBe('+ ADD FIRST FIELD');

    expect(translate('pt-BR', 'home.wodModalTitle')).toBe('CRIAR PERSONAGEM · WORLD OF DARKNESS');
    expect(translate('en', 'modal.wodClanCustomOption')).toBe('Other (custom)...');
    expect(translate('es', 'modal.wodClanCountHint', { count: 16 })).toBe(
      '16 clanes de la edición + entrada libre',
    );
    expect(translate('pt-BR', 'cards.powers.spendBloodBtn', { cost: 2 })).toBe('-2 SANGUE');
    expect(translate('en', 'cards.powers.rouseBtn')).toBe('ROUSE');
    expect(translate('es', 'xp.caitiffTag', { mult: 6 })).toBe('CAITIFF (×6)');

    expect(
      translate('pt-BR', 'fields.dotRating.groupAria', { label: 'Força', value: 3, max: 5 }),
    ).toBe('Força: 3 de 5');
    expect(
      translate('en', 'fields.dotRating.decreaseDotAria', {
        label: 'Strength',
        dot: 3,
        max: 5,
        next: 2,
      }),
    ).toBe('Strength: level 3 of 5 (click to decrease to 2)');
    expect(
      translate('es', 'fields.dotRating.setDotAria', { label: 'Fuerza', dot: 4, max: 5 }),
    ).toBe('Definir Fuerza en 4 de 5');
    expect(
      translate('en', 'fields.dotRating.quickEditAria', {
        label: 'Strength',
        value: 3,
        max: 5,
      }),
    ).toBe('Edit numeric value for Strength (current: 3 of 5)');

    expect(translate('pt-BR', 'poolComposer.rollAction', { pool: 7 })).toBe('ROLAR PARADA • 7d10');
    expect(translate('en', 'poolComposer.bloodSurgeToggle', { bonus: 3 })).toBe('BLOOD SURGE (+3)');
    expect(translate('es', 'poolComposer.hungerIndicator', { count: 2 })).toBe('ANSIA 2 DADOS');

    expect(translate('pt-BR', 'xp.acquireBtn', { cost: 5 })).toBe('ADQUIRIR · 5 XP ↗');
    expect(translate('en', 'xp.bloodPotencyCat')).toBe('BLOOD POTENCY');
    expect(translate('es', 'cards.advantages.headingV5')).toBe('CATÁLOGO OFICIAL V5 (18 VENTAJAS)');
    expect(translate('en', 'app.xpAcquired', { label: 'AWARENESS', cost: 3 })).toBe(
      '// XP: ACQUIRED AWARENESS (-3 XP)',
    );

    expect(translate('pt-BR', 'xp.ruleV5Virtue')).toBe('VANT 3 XP/PONTO · FV/HUM EM JOGO');
    expect(translate('en', 'xp.ruleV5Virtue')).toBe('ADV 3 XP/DOT · WP/HUM IN-PLAY');
    expect(translate('es', 'xp.ruleV5Virtue')).toBe('VENT 3 XP/PUNTO · VOL/HUM EN JUEGO');

    expect(translate('pt-BR', 'xp.flatPerDotFormula', { cost: 3 })).toBe('3 XP / PONTO');
    expect(translate('en', 'xp.flatPerDotFormula', { cost: 3 })).toBe('3 XP / DOT');
    expect(translate('es', 'xp.flatPerDotFormula', { cost: 3 })).toBe('3 XP / PUNTO');

    expect(translate('pt-BR', 'cards.vital.remorseCheckBtn', { pool: 2 })).toBe('TESTE DE REMORSO (2d10)');
    expect(translate('en', 'cards.vital.wpImpairedBadge')).toBe('IMPAIRED (-2)');
    expect(translate('es', 'cards.vital.frenzyBtn')).toBe('FRENESÍ / RÖTSCHRECK');
    expect(translate('en', 'sidebar.roll.rotschreckBadge')).toBe('RÖTSCHRECK');

    expect(translate('pt-BR', 'cards.vital.mendRouseBtn', { amount: 2 })).toBe('CURAR +2 (ROUSE)');
    expect(translate('en', 'cards.vital.mendRouseBtn', { amount: 3 })).toBe('MEND +3 (ROUSE)');
    expect(translate('es', 'cards.vital.mendRouseBtn', { amount: 2 })).toBe('CURAR +2 (ROUSE)');
    expect(translate('pt-BR', 'cards.vital.baneSeverityBadge', { severity: 4 })).toBe('SEVERIDADE 4');
    expect(translate('en', 'cards.vital.baneSeverityBadge', { severity: 4 })).toBe('SEVERITY 4');
    expect(translate('es', 'cards.vital.baneSeverityBadge', { severity: 4 })).toBe('SEVERIDAD 4');
    expect(translate('en', 'poolComposer.powerBonusBadge', { bonus: 2 })).toBe('+2 POWER (POTENCY)');

    expect(translate('pt-BR', 'cards.structured.touchstonesAddBtn')).toBe('+ ADICIONAR CONVICÇÃO');
    expect(translate('en', 'cards.structured.touchstonesAddBtn')).toBe('+ ADD CONVICTION');
    expect(translate('es', 'cards.structured.touchstonesAddBtn')).toBe('+ AÑADIR CONVICCIÓN');
    expect(
      translate('pt-BR', 'cards.structured.meritsFlawsSummary', { merits: 4, flaws: 2 }),
    ).toBe('+4 QUALIDADES · -2 DEFEITOS');
    expect(
      translate('en', 'cards.structured.meritsFlawsSummary', { merits: 4, flaws: 2 }),
    ).toBe('+4 MERITS · -2 FLAWS');
    expect(
      translate('es', 'cards.structured.meritsFlawsSummary', { merits: 4, flaws: 2 }),
    ).toBe('+4 MÉRITOS · -2 DEFECTOS');
    expect(translate('pt-BR', 'cards.structured.havensAddBtn')).toBe('+ ADICIONAR REFÚGIO');
    expect(translate('en', 'cards.structured.havensAddBtn')).toBe('+ ADD HAVEN');
    expect(translate('es', 'cards.structured.havensAddBtn')).toBe('+ AÑADIR REFUGIO');

    expect(translate('pt-BR', 'wizard.modeGuided')).toBe('ASSISTENTE GUIADO (4 PASSOS)');
    expect(translate('en', 'wizard.modeGuided')).toBe('GUIDED WIZARD (4 STEPS)');
    expect(translate('es', 'wizard.modeGuided')).toBe('ASISTENTE GUIADO (4 PASOS)');
    expect(translate('pt-BR', 'wizard.finishBtn')).toBe('CONCLUIR E CRIAR FICHA');
    expect(translate('en', 'wizard.finishBtn')).toBe('FINISH & CREATE SHEET');
    expect(translate('es', 'wizard.finishBtn')).toBe('FINALIZAR Y CREAR HOJA');

    expect(translate('pt-BR', 'xp.dismissErrorAria')).toBe('Fechar alerta');
    expect(translate('en', 'xp.dismissErrorAria')).toBe('Dismiss alert');
    expect(translate('es', 'xp.dismissErrorAria')).toBe('Cerrar alerta');
    expect(translate('en', 'wizard.powerLevelShort', { level: 2 })).toBe('L2');
    expect(translate('pt-BR', 'print.pureHtmlDossierTitle')).toBe('CONVICÇÕES, QUALIDADES & REFÚGIOS');

    expect(translate('pt-BR', 'cards.addButton')).toBe('ADICIONAR');
    expect(translate('pt-BR', 'sidebar.roll.messyCritical')).toBe('CRÍTICO SANGRENTO!');
    expect(translate('pt-BR', 'sidebar.roll.bestialFailure')).toBe('FALHA BESTIAL!');
    expect(translate('pt-BR', 'poolComposer.wpToggle')).toBe('+1 VONTADE');
    expect(translate('pt-BR', 'xp.upgradeBtn', { cost: 4 })).toBe('EVOLUIR · 4 XP ↗');
    expect(translate('es', 'sidebar.roll.hungerShort', { count: 2 })).toBe('A:2');
    expect(translate('pt-BR', 'modal.saveLocalAction')).toBe('SALVAR ↗');
    expect(translate('es', 'rules.suggestions.wod')).toContain('Ansia');
    expect(translate('pt-BR', 'dnd5e.skill.sleight_of_hand')).toBe('Prestidigitação');
    expect(translate('en', 'dnd5e.skill.sleight_of_hand')).toBe('Sleight of Hand');
    expect(translate('es', 'dnd5e.skill.sleight_of_hand')).toBe('Juego de Manos');
    expect(translate('pt-BR', 'dnd5e.rollModeAdv')).toBe('VANTAGEM');
    expect(translate('en', 'dnd5e.rollModeDis')).toBe('DISADVANTAGE');
    expect(translate('pt-BR', 'dnd5e.tabProgression')).toBe('/03 NÍVEL & PROGRESSÃO');
    expect(translate('en', 'dnd5e.tabProgression')).toBe('/03 LEVEL & PROGRESSION');
    expect(translate('es', 'dnd5e.tabProgression')).toBe('/03 NIVEL Y PROGRESIÓN');
    expect(translate('pt-BR', 'dnd5e.lvl.asiBadge')).toBe('NÍVEL DE ASI / TALENTO');
    expect(translate('en', 'dnd5e.prog.modeXp')).toBe('BY XP (SRD)');
    expect(translate('es', 'genericXp.spendBtn')).toBe('- GASTAR PX');
    expect(translate('pt-BR', 'dnd5e.prog.styleSessions')).toBe('META DE SESSÕES');
    expect(translate('en', 'dnd5e.prog.styleFree')).toBe('FREE MILESTONE');
    expect(translate('es', 'dnd5e.prog.entryMilestoneBadge')).toBe('HITO');
    expect(translate('pt-BR', 'dnd5e.lvl.freeMilestoneHint')).toContain('Marco Livre');
    expect(translate('en', 'dnd5e.lvl.sessionGoalReachedHint', { current: 3, target: 3 })).toContain('3/3');

    expect(translate('pt-BR', 'catalogPicker.alreadyOnSheet')).toBe('JÁ NA FICHA');
    expect(translate('en', 'catalogPicker.alreadyOnSheet')).toBe('ALREADY ON SHEET');
    expect(translate('es', 'catalogPicker.alreadyOnSheet')).toBe('YA EN LA HOJA');
    expect(translate('pt-BR', 'catalogPicker.addCustom')).toBe('+ Item Customizado');
    expect(translate('en', 'catalogPicker.addCustom')).toBe('+ Custom Item');
    expect(translate('es', 'catalogPicker.addCustom')).toBe('+ Elemento Personalizado');
    expect(translate('pt-BR', 'catalogPicker.showMore', { remaining: 12 })).toBe('MOSTRAR MAIS (12 RESTANTES)');
    expect(translate('en', 'catalogPicker.countLabel', { shown: 60, total: 85 })).toBe('60 OF 85 ITEMS');
    expect(translate('pt-BR', 'dnd5e.grimoire.catalogBtn')).toBe('+ CATÁLOGO SRD');
    expect(translate('en', 'dnd5e.grimoire.catalogBtn')).toBe('+ SRD CATALOG');
    expect(translate('es', 'dnd5e.grimoire.castLevelBtn', { level: '3º' })).toBe('LANZAR (3º)');
    expect(translate('en', 'dnd5e.grimoire.useTraitBtn')).toBe('USE');
    expect(translate('pt-BR', 'dnd5e.grimoire.concActivatedTag')).toBe('CONCENTRAÇÃO ATIVA');
    expect(translate('es', 'dnd5e.grimoire.noSlotLabel', { level: 2 })).toBe('SIN ESPACIO (2º)');
    expect(translate('pt-BR', 'dnd5e.grants.classFeatureBtn', { level: 5 })).toBe('+ TRAÇO DE CLASSE (NV 5)');
    expect(translate('en', 'dnd5e.grants.classFeatureBtn', { level: 5 })).toBe('+ CLASS FEATURE (LV 5)');
    expect(translate('es', 'dnd5e.grants.classFeatureBtn', { level: 5 })).toBe('+ RASGO DE CLASE (NV 5)');
    expect(translate('pt-BR', 'dnd5e.grants.addedToGrimoire', { name: 'Agarrador' })).toBe('Adicionado ao Grimório /02: Agarrador');
    expect(translate('en', 'dnd5e.grants.addedToGrimoire', { name: 'Grappler' })).toBe('Added to Grimoire /02: Grappler');
    expect(translate('es', 'dnd5e.grants.asiApplied', { summary: 'FUE 16→18' })).toBe('ASI aplicado: FUE 16→18');
  });

  it('provides Cyberpunk combat, weapons, cyberware, and presetI18n translations across pt-BR, en, and es', () => {
    expect(translate('pt-BR', 'cyberpunk.combat.armorHead')).toBe('SP CABEÇA');
    expect(translate('en', 'cyberpunk.combat.armorBody')).toBe('BODY SP');
    expect(translate('es', 'cyberpunk.combat.applyDamageBtn')).toBe('APLICAR DAÑO');
    expect(translate('pt-BR', 'cyberpunk.combat.repairSpBtn')).toBe('REPARAR SP');
    expect(translate('en', 'cyberpunk.combat.woundSerious')).toBe('SERIOUSLY WOUNDED (-2)');
    expect(translate('es', 'cyberpunk.combat.woundMortal')).toBe('MORTALMENTE HERIDO (-4)');
    expect(translate('pt-BR', 'cyberpunk.combat.critInjuriesHeading')).toBe('FERIMENTOS CRÍTICOS');
    expect(translate('en', 'cyberpunk.combat.explodingD10Heading')).toBe('EXPLODING 1D10');
    expect(translate('pt-BR', 'cyberpunk.combat.critBadge')).toBe('CRIT +1D10');
    expect(translate('es', 'cyberpunk.combat.fumbleBadge')).toBe('PIFIA -1D10');
    expect(translate('en', 'cyberpunk.weapons.rofLabel')).toBe('ROF');
    expect(translate('pt-BR', 'cyberpunk.weapons.ammoCounter', { current: 4, max: 8 })).toBe('4/8 MUN.');
    expect(translate('es', 'cyberpunk.weapons.fireBtn')).toBe('DISPARAR');
    expect(translate('en', 'cyberpunk.weapons.reloadBtn')).toBe('RELOAD');
    expect(translate('pt-BR', 'cyberpunk.cyberware.humanityLabel')).toBe('HUMANIDADE');
    expect(translate('es', 'cyberpunk.cyberware.effectiveEmpLabel')).toBe('EMP EFECTIVA');
    expect(translate('pt-BR', 'cyberpunk.cyberware.cyberpsychosisRisk')).toBe('RISCO DE CIBERPSICOSE');
    expect(translate('pt-BR', 'cyberpunk.catalog.openBtn')).toBe('+ CATÁLOGO');
    expect(translate('en', 'cyberpunk.catalog.openBtn')).toBe('+ CATALOG');
    expect(translate('es', 'cyberpunk.catalog.openBtn')).toBe('+ CATÁLOGO');
    expect(translate('pt-BR', 'cyberpunk.catalog.weaponsModalTitle')).toBe('CATÁLOGO · ARSENAL & ARMAS');
    expect(translate('en', 'cyberpunk.catalog.cyberwareModalTitle')).toBe('CATALOG · CYBERWARE');
    expect(translate('es', 'cyberpunk.catalog.gearModalTitle')).toBe('CATÁLOGO · PROGRAMAS Y EQUIPO');
    expect(
      translate('en', 'cyberpunk.combat.armorAblatedFlash', {
        location: 'HEAD',
        before: 11,
        after: 10,
        hp: 3,
      }),
    ).toBe('// HEAD SP: 11 → 10 (-3 HP)');

    expect(localizeCardTitle({ id: 'card_cyberpunk_combat', title: '' }, 'pt-BR')).toBe('COMBATE TÁTICO & BLINDAGEM');
    expect(localizeCardTag({ id: 'card_cyberpunk_combat', code: '' }, 'es')).toBe('//BLINDAJE_SP');
    expect(localizeFieldLabel({ key: 'armor_head', label: 'ARMOR SP (HEAD)' }, 'pt-BR')).toBe('SP CABEÇA');
    expect(localizeFieldLabel({ key: 'effective_emp', label: '' }, 'es')).toBe('EMP EFECTIVA');
    expect(localizeFieldLabel({ key: 'armor_head', label: 'Capacete Customizado' }, 'en')).toBe('Capacete Customizado');
    expect(localizeFieldRollLabel({ key: 'exploding', label: 'EXPLODING 1D10', rollLabel: 'ROLL EXPLODING 1D10' }, 'es')).toBe(
      'TIRAR 1D10 EXPLOSIVO',
    );
    expect(localizeTableColumn('WEAPON', 'pt-BR')).toBe('ARMA');

    expect(translate('pt-BR', 'diceOverlay.dismissAria')).toBe('Fechar resultado da rolagem');
    expect(translate('en', 'diceOverlay.dismissAria')).toBe('Dismiss roll result');
    expect(translate('es', 'diceOverlay.dismissAria')).toBe('Cerrar resultado de la tirada');
    expect(translate('pt-BR', 'diceOverlay.badge.messyCritical')).toBe('CRÍTICO SANGRENTO');
    expect(translate('en', 'diceOverlay.badge.messyCritical')).toBe('MESSY CRITICAL');
    expect(translate('es', 'diceOverlay.badge.botch')).toBe('PIFIA');
    expect(translate('en', 'diceOverlay.badge.nat20')).toBe('NAT 20');
  });

  it('provides localized VTT multisystem rules, range bands, conditions, and initiative across pt-BR, en, and es', () => {
    expect(translate('pt-BR', 'vtt.rules.section')).toBe('REGRAS DA CENA');
    expect(translate('en', 'vtt.rules.section')).toBe('SCENE RULES');
    expect(translate('es', 'vtt.rules.section')).toBe('REGLAS DE ESCENA');

    expect(translate('pt-BR', 'vtt.rules.metric.alternating-5-10-5')).toBe('Alternada (5/10/5)');
    expect(translate('en', 'vtt.rules.metric.alternating-5-10-5')).toBe('Alternating (5/10/5)');
    expect(translate('es', 'vtt.rules.metric.alternating-5-10-5')).toBe('Alternada (5/10/5)');

    expect(translate('pt-BR', 'vtt.rules.unit.ft')).toBe('Pés (ft)');
    expect(translate('en', 'vtt.rules.unit.ft')).toBe('Feet (ft)');
    expect(translate('es', 'vtt.rules.unit.ft')).toBe('Pies (ft)');

    expect(translate('pt-BR', 'vtt.cyberpunk.rangeLabel', { band: translate('pt-BR', 'vtt.cyberpunk.band.13-25m') })).toBe('Alcance 13–25m');
    expect(translate('en', 'vtt.cyberpunk.rangeLabel', { band: translate('en', 'vtt.cyberpunk.band.13-25m') })).toBe('Range 13–25m');
    expect(translate('es', 'vtt.cyberpunk.rangeLabel', { band: translate('es', 'vtt.cyberpunk.band.13-25m') })).toBe('Alcance 13–25m');

    expect(translate('pt-BR', 'vtt.cond.seriously_wounded')).toBe('Ferido Grave');
    expect(translate('en', 'vtt.cond.seriously_wounded')).toBe('Seriously Wounded');
    expect(translate('es', 'vtt.cond.seriously_wounded')).toBe('Herido Grave');
    expect(translate('pt-BR', 'vtt.cond.torpor')).toBe('Em Torpor');
    expect(translate('en', 'vtt.cond.torpor')).toBe('Torpor');
    expect(translate('es', 'vtt.cond.torpor')).toBe('Letargo');

    expect(translate('pt-BR', 'vtt.init.rollDnd5e')).toBe('ROLAR 1d20 + MOD');
    expect(translate('en', 'vtt.init.rollDnd5e')).toBe('ROLL 1d20 + MOD');
    expect(translate('es', 'vtt.init.rollDnd5e')).toBe('TIRAR 1d20 + MOD');
    expect(translate('pt-BR', 'vtt.init.rollCyberpunk')).toBe('ROLAR 1d10 + REF');
    expect(translate('en', 'vtt.init.rollCyberpunk')).toBe('ROLL 1d10 + REF');
    expect(translate('es', 'vtt.init.rollCyberpunk')).toBe('TIRAR 1d10 + REF');
    expect(translate('pt-BR', 'vtt.init.rollWodV20')).toBe('ROLAR 1d10 + BASE');
    expect(translate('en', 'vtt.init.rollWodV20')).toBe('ROLL 1d10 + BASE');
    expect(translate('es', 'vtt.init.rollWodV20')).toBe('TIRAR 1d10 + BASE');
    expect(translate('pt-BR', 'vtt.init.cyberpunkNoExplodeHint')).toContain('sem explosão');
    expect(translate('en', 'vtt.init.cyberpunkNoExplodeHint')).toContain('no crit/fumble explosion');
    expect(translate('es', 'vtt.init.cyberpunkNoExplodeHint')).toContain('sin explosión');
    expect(translate('pt-BR', 'vtt.init.v5NoticeTitle')).toBe('Ordem Narrativa / Simultânea (V5)');
    expect(translate('en', 'vtt.init.v5NoticeTitle')).toBe('Narrative / Simultaneous Order (V5)');
    expect(translate('es', 'vtt.init.v5NoticeTitle')).toBe('Orden Narrativo / Simultáneo (V5)');

    expect(translate('pt-BR', 'vtt.init.rollResult', { sides: 10, die: 10, signedMod: '+ 8', total: 18 })).toBe('Rolagem: 1d10 (10) + 8 = 18');
    expect(translate('en', 'vtt.init.rollResult', { sides: 10, die: 10, signedMod: '+ 8', total: 18 })).toBe('Roll: 1d10 (10) + 8 = 18');
    expect(translate('es', 'vtt.init.rollResult', { sides: 10, die: 10, signedMod: '+ 8', total: 18 })).toBe('Tirada: 1d10 (10) + 8 = 18');

    expect(translate('pt-BR', 'vtt.badge.ac')).toBe('CA');
    expect(translate('en', 'vtt.badge.ac')).toBe('AC');
    expect(translate('es', 'vtt.badge.ac')).toBe('CA');
    expect(translate('pt-BR', 'vtt.badge.sp')).toBe('SP');
    expect(translate('en', 'vtt.badge.sp')).toBe('SP');
    expect(translate('es', 'vtt.badge.sp')).toBe('SP');
  });

  it('maps all 4 D&D 5e progression entry kinds to distinct localized badges', () => {
    const tPt = (k: Parameters<typeof translate>[1], v?: Record<string, string | number>) => translate('pt-BR', k, v);
    const tEn = (k: Parameters<typeof translate>[1], v?: Record<string, string | number>) => translate('en', k, v);
    const tEs = (k: Parameters<typeof translate>[1], v?: Record<string, string | number>) => translate('es', k, v);
    const base = { id: 'e1', timestamp: '2026-11-26T20:00:00Z' };

    expect(formatDnd5eEntryBadge({ ...base, kind: 'xp_gain', deltaXp: 250 }, tPt)).toBe('+250 XP');
    expect(formatDnd5eEntryBadge({ ...base, kind: 'xp_gain' }, tPt)).toBe('+0 XP');
    expect(formatDnd5eEntryBadge({ ...base, kind: 'session', deltaSessions: 2 }, tEn)).toBe('+2 SESSION');
    expect(formatDnd5eEntryBadge({ ...base, kind: 'session' }, tPt)).toBe('+1 SESSÃO');
    expect(formatDnd5eEntryBadge({ ...base, kind: 'milestone' }, tPt)).toBe('MARCO');
    expect(formatDnd5eEntryBadge({ ...base, kind: 'milestone' }, tEn)).toBe('MILESTONE');
    expect(formatDnd5eEntryBadge({ ...base, kind: 'milestone' }, tEs)).toBe('HITO');
    expect(formatDnd5eEntryBadge({ ...base, kind: 'level_up', fromLevel: 3, toLevel: 4, hpGain: 7 }, tPt)).toBe(
      'NV 3 → 4 (+7 PV)',
    );
    expect(formatDnd5eEntryBadge({ ...base, kind: 'level_up' }, tPt)).toBe('NV 1 → 2 (+1 PV)');
  });

  it('maintains identical interpolation placeholders and guards against accidental untranslated PT-BR entries', () => {
    const ALLOWED_IDENTICAL_PT_EN_KEYS = new Set([
      'topBar.menuLabel',
      'sidebar.roll.nat20Badge',
      'sidebar.roll.nat1Badge',
      'cyberpunk.combat.critBadge',
      'cyberpunk.combat.fumbleBadge',
      'cyberpunk.weapons.rofLabel',
      'dnd5e.rollModeNormal',
      'dnd5e.abilityShort.con',
      'dnd5e.abilityShort.int',
      'system.wod.label',
      'system.wod.short',
      'system.dnd5e.short',
      'system.cyberpunk.label',
      'system.cyberpunk.short',
      'home.customGridTag',
      'tabNav.rulePresetV20',
      'tabNav.rulePresetV5',
      'tabNav.rulePresetCustom',
      'cards.defaultItemCol',
      'cards.supEqTag',
      'cards.col1Label',
      'cards.col2Label',
      'cards.strip.var',
      'cards.strip.col1',
      'cards.strip.col2',
      'cards.pool.mod',
      'cards.disciplines.caitiffBadge',
      'cards.disciplines.customCostRouse',
      'cards.powers.rouseBtn',
      'cards.powers.rouseMultiBtn',
      'cards.powers.rouseLogPrefix',
      'cards.vital.v20TrackRule',
      'cards.vital.rouseCheckBtn',
      'cards.vital.wpImpairedBadge',
      'cards.vital.wpSuperficialDmg',
      'cards.vital.bpSurge',
      'cards.vital.bpMendValue',
      'cards.vital.bpRouseRerollNone',
      'cards.vital.frenzyKindRotschreck',
      'cards.structured.touchstonesCounter',
      'sidebar.roll.surgeChip',
      'sidebar.roll.rousePass',
      'sidebar.roll.rotschreckBadge',
      'sidebar.roll.mendRouseHealedChip',
      'sidebar.roll.sucSingular',
      'sidebar.roll.sucPlural',
      'poolComposer.specToggle',
      'poolComposer.bloodSurgeToggle',
      'poolComposer.bloodSurgeRouseTag',
      'statusBar.logs',
      'statusBar.mobileLogsBtn',
      'statusBar.roomSyncingLabel',
      'statusBar.roomRetryLabel',
      'statusBar.roomSyncLabel',
      'modal.snapshotReasonManual',
      'modal.defaultTemplateName',
      'xp.presetCustom',
      'xp.caitiffTag',
      'xp.multiplierLabel',
      'xp.acquireCaitiffTag',
      'app.fieldDefault.calculated',
      'app.xpBackgroundFlash',
      'theme.eink',
      'vtt.rules.system.wod-v20',
      'vtt.rules.system.wod-v5',
      'vtt.rules.system.dnd5e',
      'vtt.rules.system.cyberpunk',
      'vtt.rules.metric.chebyshev',
      'vtt.cyberpunk.band.0-6m',
      'vtt.cyberpunk.band.7-12m',
      'vtt.cyberpunk.band.13-25m',
      'vtt.cyberpunk.band.26-50m',
      'vtt.cyberpunk.band.51-100m',
      'vtt.cyberpunk.band.101m+',
      'vtt.badge.sp',
    ]);

    const extractPlaceholders = (s: string) =>
      [...s.matchAll(/\{\{([a-zA-Z0-9_]+)\}\}/g)].map((m) => m[1]).sort();

    for (const key of Object.keys(PT_BR) as Array<keyof typeof PT_BR>) {
      const ptPh = extractPlaceholders(PT_BR[key]);
      const enPh = extractPlaceholders(EN[key]);
      const esPh = extractPlaceholders(ES[key]);
      expect(enPh, `Placeholder mismatch in EN for ${key}`).toEqual(ptPh);
      expect(esPh, `Placeholder mismatch in ES for ${key}`).toEqual(ptPh);

      if (PT_BR[key] === EN[key]) {
        expect(
          ALLOWED_IDENTICAL_PT_EN_KEYS.has(key),
          `Untranslated PT_BR key matches EN unexpectedly: ${key} = ${PT_BR[key]}`,
        ).toBe(true);
      }
    }
  });
});
