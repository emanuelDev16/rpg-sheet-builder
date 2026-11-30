import type { LocalizedText, SystemCatalog, SystemCatalogItem } from '../../systems/catalogTypes.ts';
import { CYBERPUNK_CYBERWARE_DATA, CYBERPUNK_GEAR_DATA, CYBERPUNK_WEAPONS_DATA } from './data.ts';
import {
  CYBERPUNK_CYBERWARE_SLOTS,
  CYBERPUNK_GEAR_CATEGORIES,
  CYBERPUNK_WEAPON_CATEGORIES,
  type CyberpunkCyberwareSlot,
  type CyberpunkCyberwareTuple,
  type CyberpunkGearCategory,
  type CyberpunkGearTuple,
  type CyberpunkWeaponCategory,
  type CyberpunkWeaponTuple,
} from './types.ts';

export * from './types.ts';

const SLOT_LABELS: Record<CyberpunkCyberwareSlot, LocalizedText> = {
  optic: { 'pt-BR': 'Óptico', en: 'Optic', es: 'Óptico' },
  neural: { 'pt-BR': 'Neural', en: 'Neural', es: 'Neural' },
  limb: { 'pt-BR': 'Membro', en: 'Limb', es: 'Miembro' },
  internal: { 'pt-BR': 'Interno', en: 'Internal', es: 'Interno' },
  external: { 'pt-BR': 'Externo', en: 'External', es: 'Externo' },
};

const WEAPON_LABELS: Record<CyberpunkWeaponCategory, LocalizedText> = {
  pistol: { 'pt-BR': 'Pistola', en: 'Pistol', es: 'Pistola' },
  smg: { 'pt-BR': 'SMG', en: 'SMG', es: 'Subfusil' },
  rifle: { 'pt-BR': 'Rifle', en: 'Rifle', es: 'Rifle' },
  shotgun: { 'pt-BR': 'Escopeta', en: 'Shotgun', es: 'Escopeta' },
  melee: { 'pt-BR': 'Corpo-a-Corpo', en: 'Melee', es: 'Cuerpo a Cuerpo' },
};

const GEAR_LABELS: Record<CyberpunkGearCategory, LocalizedText> = {
  booster: { 'pt-BR': 'Booster', en: 'Booster', es: 'Booster' },
  defender: { 'pt-BR': 'Defender', en: 'Defender', es: 'Defender' },
  attacker: { 'pt-BR': 'Attacker', en: 'Attacker', es: 'Attacker' },
  anti_ice: { 'pt-BR': 'Anti-ICE', en: 'Anti-ICE', es: 'Anti-ICE' },
  gear: { 'pt-BR': 'Equipamento', en: 'Gear', es: 'Equipo' },
};

const cyberwareToItem = ([id, slot, hl, name, summary]: CyberpunkCyberwareTuple): SystemCatalogItem => ({
  id, sectionId: 'cyberware', name, summary,
  costLabel: { 'pt-BR': `-${hl} HUM`, en: `-${hl} HUM`, es: `-${hl} HUM` },
  badges: [slot.toUpperCase()], tags: [slot], meta: { slot, humanityLoss: hl },
});

const weaponToItem = ([
  id, category, skillKey, damageFormula, rof, ammoMax, name, summary,
]: CyberpunkWeaponTuple): SystemCatalogItem => {
  const cost = `${damageFormula} · ROF ${rof}`;
  return {
    id, sectionId: 'weapons', name, summary,
    costLabel: { 'pt-BR': cost, en: cost, es: cost },
    badges: [category.toUpperCase(), ammoMax > 0 ? `${ammoMax}R` : 'MELEE'],
    tags: [category, skillKey], meta: { skillKey, damageFormula, rof, ammoMax, category },
  };
};

const gearToItem = ([id, category, tag, name, summary]: CyberpunkGearTuple): SystemCatalogItem => ({
  id, sectionId: 'programs_gear', name, summary,
  costLabel: { 'pt-BR': tag, en: tag, es: tag }, tags: [category], meta: { category, tag },
});

let cachedCatalog: SystemCatalog | null = null;

/** Builds and caches the IP-safe Cyberpunk (`NET//RUNNER`) lazy SystemCatalog. */
export function buildCyberpunkCatalog(): SystemCatalog {
  if (cachedCatalog) return cachedCatalog;
  cachedCatalog = {
    systemId: 'cyberpunk',
    attribution: 'GridSheet NET//RUNNER Original Tactical Catalog',
    sections: [
      {
        id: 'cyberware',
        label: { 'pt-BR': 'Cyberware', en: 'Cyberware', es: 'Cyberware' },
        filterGroups: [{
          id: 'slot',
          label: { 'pt-BR': 'Slot', en: 'Slot', es: 'Ranura' },
          options: CYBERPUNK_CYBERWARE_SLOTS.map((slot) => ({ value: slot, label: SLOT_LABELS[slot] })),
        }],
        items: CYBERPUNK_CYBERWARE_DATA.map(cyberwareToItem),
      },
      {
        id: 'weapons',
        label: { 'pt-BR': 'Armas', en: 'Weapons', es: 'Armas' },
        filterGroups: [{
          id: 'category',
          label: { 'pt-BR': 'Categoria', en: 'Category', es: 'Categoría' },
          options: CYBERPUNK_WEAPON_CATEGORIES.map((cat) => ({ value: cat, label: WEAPON_LABELS[cat] })),
        }],
        items: CYBERPUNK_WEAPONS_DATA.map(weaponToItem),
      },
      {
        id: 'programs_gear',
        label: { 'pt-BR': 'Programas & Equipamentos', en: 'Programs & Gear', es: 'Programas y Equipo' },
        filterGroups: [{
          id: 'category',
          label: { 'pt-BR': 'Categoria', en: 'Category', es: 'Categoría' },
          options: CYBERPUNK_GEAR_CATEGORIES.map((cat) => ({ value: cat, label: GEAR_LABELS[cat] })),
        }],
        items: CYBERPUNK_GEAR_DATA.map(gearToItem),
      },
    ],
  };
  return cachedCatalog;
}
