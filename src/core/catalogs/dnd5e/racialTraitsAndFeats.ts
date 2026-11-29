import type { LocalizedText, SystemCatalogItem } from '../../systems/catalogTypes.ts';

export const DND5E_RACES = [
  'dwarf', 'elf', 'halfling', 'human', 'dragonborn', 'gnome', 'half_elf', 'half_orc', 'tiefling',
] as const;

export type Dnd5eRaceId = (typeof DND5E_RACES)[number];

export const DND5E_RACE_LABELS: Record<Dnd5eRaceId, LocalizedText> = {
  dwarf: { 'pt-BR': 'Anão', en: 'Dwarf', es: 'Enano' },
  elf: { 'pt-BR': 'Elfo', en: 'Elf', es: 'Elfo' },
  halfling: { 'pt-BR': 'Halfling', en: 'Halfling', es: 'Mediano' },
  human: { 'pt-BR': 'Humano', en: 'Human', es: 'Humano' },
  dragonborn: { 'pt-BR': 'Draconato', en: 'Dragonborn', es: 'Dracónido' },
  gnome: { 'pt-BR': 'Gnomo', en: 'Gnome', es: 'Gnomo' },
  half_elf: { 'pt-BR': 'Meio-Elfo', en: 'Half-Elf', es: 'Semielfo' },
  half_orc: { 'pt-BR': 'Meio-Orc', en: 'Half-Orc', es: 'Semiorco' },
  tiefling: { 'pt-BR': 'Tiefling', en: 'Tiefling', es: 'Tiefling' },
};

export type Dnd5eTraitFeatTuple = readonly [
  id: string,
  kind: 'racial_trait' | 'feat',
  race: Dnd5eRaceId | null,
  tags: readonly string[],
  name: LocalizedText,
  summary: LocalizedText,
];

/** D&D 5e SRD 5.1 (CC-BY-4.0) 9 races traits + official SRD Grappler feat. */
export const DND5E_RACIAL_TRAITS_AND_FEATS: readonly Dnd5eTraitFeatTuple[] = [
  // --- Dwarf ---
  ['dwarf-darkvision', 'racial_trait', 'dwarf', ['vision'],
    { 'pt-BR': 'Visão no Escuro (Anão)', en: 'Darkvision (Dwarf)', es: 'Visión en la oscuridad (Enano)' },
    { 'pt-BR': 'Enxerga 18m na penumbra como luz plena e na escuridão como penumbra (tons de cinza)', en: 'See 60ft in dim light as bright light, and darkness as dim light (gray)', es: 'Ves 18m en luz tenue como brillante y en oscuridad como tenue (grises)' }],
  ['dwarf-resilience', 'racial_trait', 'dwarf', ['defense'],
    { 'pt-BR': 'Resiliência Anã', en: 'Dwarven Resilience', es: 'Resistencia enana' },
    { 'pt-BR': 'Vantagem em salvaguardas contra veneno e resistência a dano de veneno', en: 'Advantage on saving throws against poison and resistance to poison damage', es: 'Ventaja en salvaciones contra veneno y resistencia al daño por veneno' }],
  ['dwarf-combat-training', 'racial_trait', 'dwarf', ['proficiency'],
    { 'pt-BR': 'Treinamento Anão em Combate', en: 'Dwarven Combat Training', es: 'Entrenamiento de combate enano' },
    { 'pt-BR': 'Proficiência com machado de batalha, machadinha, martelo leve e martelo de guerra', en: 'Proficiency with battleaxe, handaxe, light hammer, and warhammer', es: 'Competencia con hacha de batalla, hacha de mano, martillo ligero y de guerra' }],
  ['dwarf-stonecunning', 'racial_trait', 'dwarf', ['exploration'],
    { 'pt-BR': 'Especialização em Rochas', en: 'Stonecunning', es: 'Afinidad con la piedra' },
    { 'pt-BR': 'Soma dobro da proficiência em História relacionada à origem de obras em pedra', en: 'Double proficiency bonus on History checks related to the origin of stonework', es: 'Doblas competencia en Historia relacionada con el origen de trabajos en piedra' }],
  ['dwarf-toughness', 'racial_trait', 'dwarf', ['hill-dwarf'],
    { 'pt-BR': 'Tenacidade Anã (Colina)', en: 'Dwarven Toughness (Hill)', es: 'Tenacidad enana (Colina)' },
    { 'pt-BR': '+1 PV máximo no 1º nível e +1 PV adicional a cada novo nível', en: '+1 maximum HP at 1st level and +1 extra HP every time you gain a level', es: '+1 PG máx. en nivel 1 y +1 PG adicional cada vez que subes de nivel' }],

  // --- Elf ---
  ['elf-darkvision', 'racial_trait', 'elf', ['vision'],
    { 'pt-BR': 'Visão no Escuro (Elfo)', en: 'Darkvision (Elf)', es: 'Visión en la oscuridad (Elfo)' },
    { 'pt-BR': 'Enxerga 18m na penumbra como luz plena e na escuridão como penumbra (tons de cinza)', en: 'See 60ft in dim light as bright light, and darkness as dim light (gray)', es: 'Ves 18m en luz tenue como brillante y en oscuridad como tenue (grises)' }],
  ['elf-keen-senses', 'racial_trait', 'elf', ['proficiency'],
    { 'pt-BR': 'Sentidos Aguçados', en: 'Keen Senses', es: 'Sentidos agudos' },
    { 'pt-BR': 'Proficiência na perícia Percepção', en: 'Proficiency in the Perception skill', es: 'Competencia en la habilidad Percepción' }],
  ['elf-fey-ancestry', 'racial_trait', 'elf', ['defense'],
    { 'pt-BR': 'Ancestral Feérico (Elfo)', en: 'Fey Ancestry (Elf)', es: 'Linaje feérico (Elfo)' },
    { 'pt-BR': 'Vantagem em salvaguardas contra ser enfeitiçado; magia não pode colocá-lo para dormir', en: 'Advantage on saves against being charmed; magic cannot put you to sleep', es: 'Ventaja en salvaciones contra hechizo; la magia no puede dormirte' }],
  ['elf-trance', 'racial_trait', 'elf', ['rest'],
    { 'pt-BR': 'Transe', en: 'Trance', es: 'Trance' },
    { 'pt-BR': 'Não dorme; medita 4 horas por dia para obter o mesmo benefício de 8 horas de sono', en: 'Do not sleep; meditate 4 hours a day to gain the benefit of 8 hours of sleep', es: 'No duermes; meditas 4 horas al día para obtener el beneficio de 8 horas de sueño' }],
  ['elf-weapon-training', 'racial_trait', 'elf', ['high-elf'],
    { 'pt-BR': 'Treinamento Élfico com Armas', en: 'Elf Weapon Training', es: 'Entrenamiento con armas élficas' },
    { 'pt-BR': 'Proficiência com espada longa, espada curta, arco curto e arco longo (Alto Elfo)', en: 'Proficiency with longsword, shortsword, shortbow, and longbow (High Elf)', es: 'Competencia con espada larga, espada corta, arco corto y arco largo (Alto elfo)' }],
  ['elf-high-cantrip', 'racial_trait', 'elf', ['high-elf'],
    { 'pt-BR': 'Truque de Alto Elfo', en: 'High Elf Cantrip', es: 'Truco de Alto Elfo' },
    { 'pt-BR': 'Conhece 1 truque da lista de Mago; conjura usando Inteligência', en: 'Know 1 cantrip of your choice from the Wizard spell list; INT is spellcasting ability', es: 'Conoces 1 truco de la lista de Mago; usas Inteligencia para lanzarlo' }],

  // --- Halfling ---
  ['halfling-lucky', 'racial_trait', 'halfling', ['dice'],
    { 'pt-BR': 'Sortudo', en: 'Lucky', es: 'Afortunado' },
    { 'pt-BR': 'Ao rolar 1 no d20 em ataque, teste de atributo ou salvaguarda, rerrola e usa o novo resultado', en: 'When you roll a 1 on a d20 for attack, check, or save, reroll and use the new roll', es: 'Al sacar 1 en el d20 en ataque, prueba o salvación, repites y usas el nuevo valor' }],
  ['halfling-brave', 'racial_trait', 'halfling', ['defense'],
    { 'pt-BR': 'Bravura', en: 'Brave', es: 'Valiente' },
    { 'pt-BR': 'Vantagem em salvaguardas contra ficar amedrontado', en: 'Advantage on saving throws against being frightened', es: 'Ventaja en tiradas de salvación contra estar asustado' }],
  ['halfling-nimbleness', 'racial_trait', 'halfling', ['movement'],
    { 'pt-BR': 'Agilidade Halfling', en: 'Halfling Nimbleness', es: 'Agilidad mediana' },
    { 'pt-BR': 'Pode mover-se através do espaço de qualquer criatura de tamanho maior que o seu', en: 'Move through the space of any creature that is of a size larger than yours', es: 'Puedes moverte a través del espacio de cualquier criatura de tamaño mayor al tuyo' }],
  ['halfling-naturally-stealthy', 'racial_trait', 'halfling', ['lightfoot'],
    { 'pt-BR': 'Furtividade Natural (Pés-Leves)', en: 'Naturally Stealthy (Lightfoot)', es: 'Sigiloso por naturaleza (Piesligeros)' },
    { 'pt-BR': 'Pode tentar se esconder mesmo quando estiver apenas atrás de uma criatura Média+', en: 'Attempt to hide even when obscured only by a creature at least one size larger', es: 'Puedes intentar esconderte tras una criatura al menos un tamaño mayor' }],

  // --- Human ---
  ['human-versatile-heritage', 'racial_trait', 'human', ['abilities'],
    { 'pt-BR': 'Versatilidade Humana', en: 'Human Versatile Heritage', es: 'Herencia versátil humana' },
    { 'pt-BR': '+1 em todos os 6 valores de atributo, deslocamento 9m (30ft) e 1 idioma adicional', en: '+1 to all 6 ability scores, 30ft speed, and 1 extra language of your choice', es: '+1 en las 6 características, velocidad 9m (30ft) y 1 idioma adicional' }],

  // --- Dragonborn ---
  ['dragonborn-draconic-ancestry', 'racial_trait', 'dragonborn', ['lineage'],
    { 'pt-BR': 'Ancestralidade Dracônica', en: 'Draconic Ancestry', es: 'Linaje dracónico' },
    { 'pt-BR': 'Escolhe um tipo de dragão; define o tipo de dano e formato da Arma de Sopro e Resistência', en: 'Choose a dragon type; determines damage type and area of Breath Weapon & Resistance', es: 'Eliges tipo de dragón; define daño y área de Arma de aliento y Resistencia' }],
  ['dragonborn-breath-weapon', 'racial_trait', 'dragonborn', ['combat'],
    { 'pt-BR': 'Arma de Sopro', en: 'Breath Weapon', es: 'Arma de aliento' },
    { 'pt-BR': 'Ação: exala cone 4,5m ou linha 9m (2d6→5d6; CD 8+CON+prof para metade; 1/desc. curto)', en: 'Action: 15ft cone or 30ft line (2d6→5d6; DC 8+CON+prof half; 1/short rest)', es: 'Acción: cono 4,5m o línea 9m (2d6→5d6; CD 8+CON+comp mitad; 1/desc. corto)' }],
  ['dragonborn-damage-resistance', 'racial_trait', 'dragonborn', ['defense'],
    { 'pt-BR': 'Resistência a Dano Dracônico', en: 'Draconic Damage Resistance', es: 'Resistencia al daño dracónico' },
    { 'pt-BR': 'Resistência ao tipo de dano associado à sua Ancestralidade Dracônica', en: 'Resistance to the damage type associated with your Draconic Ancestry', es: 'Resistencia al tipo de daño asociado a tu Linaje dracónico' }],

  // --- Gnome ---
  ['gnome-darkvision', 'racial_trait', 'gnome', ['vision'],
    { 'pt-BR': 'Visão no Escuro (Gnomo)', en: 'Darkvision (Gnome)', es: 'Visión en la oscuridad (Gnomo)' },
    { 'pt-BR': 'Enxerga 18m na penumbra como luz plena e na escuridão como penumbra (tons de cinza)', en: 'See 60ft in dim light as bright light, and darkness as dim light (gray)', es: 'Ves 18m en luz tenue como brillante y en oscuridad como tenue (grises)' }],
  ['gnome-cunning', 'racial_trait', 'gnome', ['defense'],
    { 'pt-BR': 'Esperteza Gnômica', en: 'Gnome Cunning', es: 'Astucia gnoma' },
    { 'pt-BR': 'Vantagem em todas as salvaguardas de INT, SAB e CAR contra magia', en: 'Advantage on all INT, WIS, and CHA saving throws against magic', es: 'Ventaja en todas las salvaciones de INT, SAB y CAR contra magia' }],
  ['gnome-artificers-lore', 'racial_trait', 'gnome', ['rock-gnome'],
    { 'pt-BR': 'Conhecimento de Artífice (Rochas)', en: "Artificer's Lore (Rock)", es: 'Saber de artífice (Rocas)' },
    { 'pt-BR': 'Soma dobro da proficiência em História sobre itens mágicos, alquímicos ou tecnológicos', en: 'Add twice proficiency bonus to History checks on magic, alchemical, or tech items', es: 'Doblas competencia en Historia sobre objetos mágicos, alquímicos o tecnológicos' }],
  ['gnome-tinker', 'racial_trait', 'gnome', ['rock-gnome'],
    { 'pt-BR': 'Engenhoqueiro (Rochas)', en: 'Tinker (Rock Gnome)', es: 'Manitas (Gnomo de las rocas)' },
    { 'pt-BR': 'Proficiência com ferramentas de artesão; constrói mecanismos minúsculos em 1h e 10 PO', en: 'Proficiency with artisan’s tools; craft tiny clockwork devices (1h, 10 gp)', es: 'Competencia con herramientas de artesano; creas ingenios diminutos (1h, 10 po)' }],

  // --- Half-Elf ---
  ['half-elf-darkvision', 'racial_trait', 'half_elf', ['vision'],
    { 'pt-BR': 'Visão no Escuro (Meio-Elfo)', en: 'Darkvision (Half-Elf)', es: 'Visión en la oscuridad (Semielfo)' },
    { 'pt-BR': 'Enxerga 18m na penumbra como luz plena e na escuridão como penumbra (tons de cinza)', en: 'See 60ft in dim light as bright light, and darkness as dim light (gray)', es: 'Ves 18m en luz tenue como brillante y en oscuridad como tenue (grises)' }],
  ['half-elf-fey-ancestry', 'racial_trait', 'half_elf', ['defense'],
    { 'pt-BR': 'Ancestral Feérico (Meio-Elfo)', en: 'Fey Ancestry (Half-Elf)', es: 'Linaje feérico (Semielfo)' },
    { 'pt-BR': 'Vantagem em salvaguardas contra ser enfeitiçado; magia não pode colocá-lo para dormir', en: 'Advantage on saves against being charmed; magic cannot put you to sleep', es: 'Ventaja en salvaciones contra hechizo; la magia no puede dormirte' }],
  ['half-elf-skill-versatility', 'racial_trait', 'half_elf', ['proficiency'],
    { 'pt-BR': 'Versatilidade em Perícias', en: 'Skill Versatility', es: 'Versatilidad con habilidades' },
    { 'pt-BR': 'Ganha proficiência em duas perícias à sua escolha', en: 'Gain proficiency in two skills of your choice', es: 'Ganas competencia en dos habilidades a tu elección' }],

  // --- Half-Orc ---
  ['half-orc-darkvision', 'racial_trait', 'half_orc', ['vision'],
    { 'pt-BR': 'Visão no Escuro (Meio-Orc)', en: 'Darkvision (Half-Orc)', es: 'Visión en la oscuridad (Semiorco)' },
    { 'pt-BR': 'Enxerga 18m na penumbra como luz plena e na escuridão como penumbra (tons de cinza)', en: 'See 60ft in dim light as bright light, and darkness as dim light (gray)', es: 'Ves 18m en luz tenue como brillante y en oscuridad como tenue (grises)' }],
  ['half-orc-menacing', 'racial_trait', 'half_orc', ['proficiency'],
    { 'pt-BR': 'Ameaçador', en: 'Menacing', es: 'Amenazador' },
    { 'pt-BR': 'Proficiência na perícia Intimidação', en: 'Proficiency in the Intimidation skill', es: 'Competencia en la habilidad Intimidación' }],
  ['half-orc-relentless-endurance', 'racial_trait', 'half_orc', ['defense'],
    { 'pt-BR': 'Resistência Implacável', en: 'Relentless Endurance', es: 'Aguante implacable' },
    { 'pt-BR': '1/descanso longo: ao cair a 0 PV sem morrer instantaneamente, fica com 1 PV', en: '1/long rest: when reduced to 0 HP but not killed outright, drop to 1 HP instead', es: '1/descanso largo: al caer a 0 PG sin morir al instante, quedas con 1 PG' }],
  ['half-orc-savage-attacks', 'racial_trait', 'half_orc', ['combat'],
    { 'pt-BR': 'Ataques Selvagens', en: 'Savage Attacks', es: 'Ataques salvajes' },
    { 'pt-BR': 'Em acerto crítico corpo a corpo, rola um dado de dano adicional da arma', en: 'On a melee weapon critical hit, roll one of the weapon’s damage dice one extra time', es: 'En crítico con arma CaC, tiras un dado de daño adicional del arma' }],

  // --- Tiefling ---
  ['tiefling-darkvision', 'racial_trait', 'tiefling', ['vision'],
    { 'pt-BR': 'Visão no Escuro (Tiefling)', en: 'Darkvision (Tiefling)', es: 'Visión en la oscuridad (Tiefling)' },
    { 'pt-BR': 'Enxerga 18m na penumbra como luz plena e na escuridão como penumbra (tons de cinza)', en: 'See 60ft in dim light as bright light, and darkness as dim light (gray)', es: 'Ves 18m en luz tenue como brillante y en oscuridad como tenue (grises)' }],
  ['tiefling-hellish-resistance', 'racial_trait', 'tiefling', ['defense'],
    { 'pt-BR': 'Resistência Infernal', en: 'Hellish Resistance', es: 'Resistencia infernal' },
    { 'pt-BR': 'Resistência a dano de fogo', en: 'Resistance to fire damage', es: 'Resistencia al daño por fuego' }],
  ['tiefling-infernal-legacy', 'racial_trait', 'tiefling', ['spellcasting'],
    { 'pt-BR': 'Legado Infernal', en: 'Infernal Legacy', es: 'Legado infernal' },
    { 'pt-BR': 'Taumaturgia (Nv 1), Repreensão Infernal 2º (Nv 3) e Escuridão (Nv 5) 1/desc. longo usando CAR', en: 'Thaumaturgy (Lv 1), Hellish Rebuke 2nd (Lv 3), Darkness (Lv 5) 1/long rest using CHA', es: 'Taumaturgia (Nv 1), Reprensión infernal 2º (Nv 3) y Oscuridad (Nv 5) con CAR' }],

  // --- SRD 5.1 Feat ---
  ['feat-grappler', 'feat', null, ['combat', 'str-13'],
    { 'pt-BR': 'Agarrador', en: 'Grappler', es: 'Apresador' },
    { 'pt-BR': 'Req: FOR 13+. Vantagem em ataques contra criatura agarrada por você; ação para imobilizar (ambos impedidos)', en: 'Prereq: STR 13+. Advantage on attacks vs creature you grapple; action to pin (both restrained)', es: 'Req: FUE 13+. Ventaja en ataques contra criatura apresada por ti; acción para inmovilizar' }],
];

export function traitOrFeatToCatalogItem(t: Dnd5eTraitFeatTuple): SystemCatalogItem {
  const [id, kind, race, extraTags, name, summary] = t;
  const costLabel: LocalizedText = race
    ? DND5E_RACE_LABELS[race]
    : { 'pt-BR': 'Talento', en: 'Feat', es: 'Dote' };
  return {
    id,
    sectionId: 'traits_feats',
    name,
    summary,
    costLabel,
    badges: [kind === 'feat' ? 'FEAT' : 'RACIAL'],
    tags: [kind, ...(race ? [race] : []), ...extraTags],
    meta: race ? { kind, race } : { kind },
  };
}
