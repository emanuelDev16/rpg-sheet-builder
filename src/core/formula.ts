import {
  executeWodPool,
  parseWodPoolExpression,
  type FrenzyKind,
  type RulePreset,
  type SoakDamageType,
  type V5RollStatus,
  type WodOutcome,
  type WodPoolOptions,
} from './wodRules.ts';

export type {
  DisciplineRouseCheckResult,
  FrenzyKind,
  FrenzyRollOptions,
  FrenzyRollResult,
  FrenzySheetFieldInput,
  FrenzySheetInput,
  RemorseCheckResult,
  RulePreset,
  SoakDamageType,
  V20FrenzyVirtue,
  V5BloodPotencyStats,
  V5FeedingPenaltyKey,
  V5RollStatus,
  WodOutcome,
  WodPoolOptions,
} from './wodRules.ts';

export {
  canRerollDisciplineRouse,
  computeRemainingDamageAfterSoak,
  evaluateV5Rolls,
  executeDisciplineRouseCheck,
  executeRemorseCheck,
  executeRouseCheck,
  getV5BloodPotencyStats,
  getV5BloodSurgeBonus,
  isWodPoolExpression,
  normalizeRulePreset,
  parseWodPoolExpression,
  rerollV5PoolDice,
  resolveFrenzyRoll,
} from './wodRules.ts';

export type VariableMap = Record<string, number>;

export const MAX_RECURSION_DEPTH = 15;
export const MAX_DICE_COUNT = 100;
export const MAX_DICE_SIDES = 1000;
export const MAX_FORMULA_LENGTH = 256;

export interface FormulaResult {
  ok: boolean;
  value: number;
  formatted: string;
  error?: string;
}

export interface EvaluateFormulaOptions {
  formulaMap?: Record<string, string>;
  visited?: Set<string>;
  depth?: number;
  resolvedMemo?: Record<string, number>;
}

export interface DiceRollResult {
  ok: boolean;
  total: number;
  resolvedExpression: string;
  breakdown: string;
  rolls: number[];
  isCritical?: boolean;
  isFumble?: boolean;
  isPoolRoll?: boolean;
  difficulty?: number;
  specialty?: boolean;
  willpowerUsed?: boolean;
  isSoak?: boolean;
  soakDamageType?: SoakDamageType;
  rawDiceSuccesses?: number;
  onesCount?: number;
  canceledOnes?: number;
  doubledTensCount?: number;
  outcome?: WodOutcome;
  status?: V5RollStatus;
  margin?: number;
  rulePreset?: RulePreset;
  woundPenalty?: number;
  normalDice?: number[];
  hungerDice?: number;
  hungerRolls?: number[];
  messyCritical?: boolean;
  bestialFailure?: boolean;
  critPairsCount?: number;
  isRouseCheck?: boolean;
  hungerDelta?: number;
  isBloodSurge?: boolean;
  isWillpowerReroll?: boolean;
  isRemorseCheck?: boolean;
  isFrenzyRoll?: boolean;
  frenzyKind?: FrenzyKind;
  humanityLost?: boolean;
  rerolledIndices?: number[];
  error?: string;
}

type Token =
  | { type: 'num'; value: number }
  | { type: 'id'; value: string }
  | { type: 'op'; value: '+' | '-' | '*' | '/' }
  | { type: 'lparen' }
  | { type: 'rparen' }
  | { type: 'comma' };

const ALLOWED_FUNCTIONS: Record<string, (...args: number[]) => number> = Object.assign(
  Object.create(null) as Record<string, (...args: number[]) => number>,
  {
    floor: (x: number) => Math.floor(x),
    ceil: (x: number) => Math.ceil(x),
    round: (x: number) => Math.round(x),
    abs: (x: number) => Math.abs(x),
    min: (...args: number[]) => {
      if (args.length === 0) throw new Error('min() requer argumentos');
      return Math.min(...args);
    },
    max: (...args: number[]) => {
      if (args.length === 0) throw new Error('max() requer argumentos');
      return Math.max(...args);
    },
  },
);

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let numStr = '';
      let dotCount = 0;
      while (i < input.length && /[0-9.]/.test(input[i])) {
        if (input[i] === '.') dotCount += 1;
        if (dotCount > 1) throw new Error(`Número inválido próximo a "${numStr}"`);
        numStr += input[i];
        i += 1;
      }
      const parsed = Number(numStr);
      if (Number.isNaN(parsed)) throw new Error(`Número inválido: ${numStr}`);
      tokens.push({ type: 'num', value: parsed });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let id = '';
      while (i < input.length && /[a-zA-Z0-9_]/.test(input[i])) {
        id += input[i];
        i += 1;
      }
      tokens.push({ type: 'id', value: id.toLowerCase() });
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/') {
      tokens.push({ type: 'op', value: ch });
      i += 1;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i += 1;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i += 1;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'comma' });
      i += 1;
      continue;
    }
    throw new Error(`Caractere não suportado: "${ch}"`);
  }
  return tokens;
}

class Parser {
  private pos = 0;
  private readonly tokens: Token[];
  private readonly vars: VariableMap;
  private readonly options?: EvaluateFormulaOptions;
  private depth: number;

  constructor(tokens: Token[], vars: VariableMap, options?: EvaluateFormulaOptions) {
    this.tokens = tokens;
    this.vars = vars;
    this.options = options;
    this.depth = options?.depth ?? 0;
  }

  parse(): number {
    if (this.tokens.length === 0) {
      throw new Error('Fórmula vazia');
    }
    const result = this.parseExpression();
    if (this.pos < this.tokens.length) {
      throw new Error('Expressão incompleta ou tokens extras');
    }
    return result;
  }

  private peek(): Token | undefined {
    return this.tokens[this.pos];
  }

  private consume(): Token {
    const tok = this.tokens[this.pos];
    this.pos += 1;
    return tok;
  }

  private enterDepth(): void {
    this.depth += 1;
    if (this.depth > MAX_RECURSION_DEPTH) {
      throw new Error(`Profundidade máxima de recursão excedida (${MAX_RECURSION_DEPTH})`);
    }
  }

  private leaveDepth(): void {
    this.depth -= 1;
  }

  private parseExpression(): number {
    let left = this.parseTerm();
    while (true) {
      const tok = this.peek();
      if (tok?.type === 'op' && (tok.value === '+' || tok.value === '-')) {
        this.consume();
        const right = this.parseTerm();
        left = tok.value === '+' ? left + right : left - right;
      } else {
        break;
      }
    }
    return left;
  }

  private parseTerm(): number {
    let left = this.parseUnary();
    while (true) {
      const tok = this.peek();
      if (tok?.type === 'op' && (tok.value === '*' || tok.value === '/')) {
        this.consume();
        const right = this.parseUnary();
        if (tok.value === '/') {
          if (right === 0) throw new Error('Divisão por zero');
          left = left / right;
        } else {
          left = left * right;
        }
      } else {
        break;
      }
    }
    return left;
  }

  private parseUnary(): number {
    const tok = this.peek();
    if (tok?.type === 'op' && (tok.value === '+' || tok.value === '-')) {
      this.consume();
      this.enterDepth();
      try {
        const val = this.parseUnary();
        return tok.value === '-' ? -val : val;
      } finally {
        this.leaveDepth();
      }
    }
    return this.parsePrimary();
  }

  private parsePrimary(): number {
    const tok = this.peek();
    if (!tok) throw new Error('Fim inesperado da fórmula');

    if (tok.type === 'num') {
      this.consume();
      return tok.value;
    }

    if (tok.type === 'lparen') {
      this.consume();
      this.enterDepth();
      try {
        const val = this.parseExpression();
        const close = this.peek();
        if (close?.type !== 'rparen') throw new Error('Parêntese ")" ausente');
        this.consume();
        return val;
      } finally {
        this.leaveDepth();
      }
    }

    if (tok.type === 'id') {
      this.consume();
      const next = this.peek();
      if (next?.type === 'lparen') {
        if (!Object.hasOwn(ALLOWED_FUNCTIONS, tok.value)) {
          throw new Error(`Função desconhecida: "${tok.value}"`);
        }
        const fn = ALLOWED_FUNCTIONS[tok.value];
        this.consume(); // '('
        this.enterDepth();
        try {
          const args: number[] = [];
          if (this.peek()?.type !== 'rparen') {
            args.push(this.parseExpression());
            while (this.peek()?.type === 'comma') {
              this.consume();
              args.push(this.parseExpression());
            }
          }
          if (this.peek()?.type !== 'rparen') throw new Error(`Parêntese ")" ausente em ${tok.value}()`);
          this.consume();
          return fn(...args);
        } finally {
          this.leaveDepth();
        }
      }

      const memo = this.options?.resolvedMemo;
      if (memo && Object.prototype.hasOwnProperty.call(memo, tok.value)) {
        return memo[tok.value];
      }
      if (this.options?.visited?.has(tok.value)) {
        const chain = [...this.options.visited, tok.value].join(' -> ');
        throw new Error(`Referência circular detectada: ${chain}`);
      }
      const formulaMap = this.options?.formulaMap;
      if (formulaMap && Object.prototype.hasOwnProperty.call(formulaMap, tok.value)) {
        const nextDepth = this.depth + 1;
        if (nextDepth > MAX_RECURSION_DEPTH) {
          throw new Error(`Profundidade máxima de recursão excedida (${MAX_RECURSION_DEPTH})`);
        }
        const nextVisited = new Set(this.options?.visited ?? []);
        nextVisited.add(tok.value);
        const subResult = evaluateFormula(formulaMap[tok.value], this.vars, false, {
          formulaMap,
          visited: nextVisited,
          depth: nextDepth,
          resolvedMemo: memo,
        });
        if (!subResult.ok) {
          throw new Error(subResult.error ?? `Erro ao resolver "${tok.value}"`);
        }
        if (memo) {
          memo[tok.value] = subResult.value;
        }
        return subResult.value;
      }

      if (Object.prototype.hasOwnProperty.call(this.vars, tok.value)) {
        return this.vars[tok.value];
      }
      throw new Error(`Variável indefinida: "${tok.value}"`);
    }

    throw new Error('Token inesperado na fórmula');
  }
}

export function formatSigned(value: number, showPlus = true): string {
  if (!Number.isFinite(value)) return 'ERR';
  const rounded = Number.isInteger(value) ? value : Number(value.toFixed(1));
  if (showPlus && rounded >= 0) return `+${rounded}`;
  return `${rounded}`;
}

export function evaluateFormula(
  expression: string,
  vars: VariableMap,
  showPlus = true,
  options?: EvaluateFormulaOptions,
): FormulaResult {
  try {
    const trimmed = expression.trim();
    if (trimmed.length > MAX_FORMULA_LENGTH) {
      return {
        ok: false,
        value: 0,
        formatted: 'ERR',
        error: `Fórmula excede o tamanho máximo (${MAX_FORMULA_LENGTH} caracteres)`,
      };
    }
    if ((options?.depth ?? 0) > MAX_RECURSION_DEPTH) {
      return {
        ok: false,
        value: 0,
        formatted: 'ERR',
        error: `Profundidade máxima de recursão excedida (${MAX_RECURSION_DEPTH})`,
      };
    }
    const tokens = tokenize(trimmed);
    const parser = new Parser(tokens, vars, options);
    const val = parser.parse();
    if (!Number.isFinite(val)) {
      return { ok: false, value: 0, formatted: 'ERR', error: 'Resultado numérico inválido' };
    }
    return {
      ok: true,
      value: val,
      formatted: formatSigned(val, showPlus),
    };
  } catch (err) {
    return {
      ok: false,
      value: 0,
      formatted: 'ERR',
      error: err instanceof Error ? err.message : 'Erro de sintaxe',
    };
  }
}

export function rollDiceExpression(
  expression: string,
  vars: VariableMap,
  rng: () => number = Math.random,
  options: WodPoolOptions = {},
): DiceRollResult {
  const cleaned = expression.trim();
  if (!cleaned) {
    return {
      ok: false,
      total: 0,
      resolvedExpression: '',
      breakdown: 'Expressão vazia',
      rolls: [],
      error: 'Expressão de rolagem vazia',
    };
  }
  if (cleaned.length > MAX_FORMULA_LENGTH) {
    const message = `Expressão excede o tamanho máximo (${MAX_FORMULA_LENGTH} caracteres)`;
    return {
      ok: false,
      total: 0,
      resolvedExpression: cleaned.slice(0, MAX_FORMULA_LENGTH),
      breakdown: message,
      rolls: [],
      error: message,
    };
  }

  const parsedPool = parseWodPoolExpression(cleaned);
  if (parsedPool) {
    return executeWodPool(
      parsedPool.countExpr,
      parsedPool.diffExpr,
      vars,
      rng,
      evaluateFormula,
      options,
      parsedPool.hasExplicitDiff,
    );
  }

  // Replace known variable identifiers (non-dice identifiers) with their numeric values
  const substituted = cleaned.replace(/\b([a-zA-Z_][a-zA-Z0-9_]*)\b/g, (match) => {
    const lower = match.toLowerCase();
    if (/^d\d+$/i.test(lower)) {
      return `1${lower}`;
    }
    if (Object.prototype.hasOwnProperty.call(vars, lower)) {
      const val = vars[lower];
      return val < 0 ? `(${val})` : `${val}`;
    }
    return match;
  });

  const allRolls: number[] = [];
  const diceDisplayParts: string[] = [];
  let hasSingleD20 = false;
  let singleD20Roll = 0;

  let diceCount = 0;
  let totalDiceRolled = 0;
  let mathExpr = '';
  try {
    mathExpr = substituted.replace(/(?<![a-zA-Z0-9_])(\d*)d(\d+)\b/gi, (_full, countStr: string, sidesStr: string) => {
      const count = countStr ? Number(countStr) : 1;
      const sides = Number(sidesStr);
      if (!Number.isInteger(count) || count < 1 || count > MAX_DICE_COUNT) {
        throw new Error(`Quantidade de dados inválida: ${count} (máx ${MAX_DICE_COUNT})`);
      }
      totalDiceRolled += count;
      if (totalDiceRolled > MAX_DICE_COUNT) {
        throw new Error(`Quantidade total de dados excede o limite (${MAX_DICE_COUNT})`);
      }
      if (!Number.isInteger(sides) || sides < 2 || sides > MAX_DICE_SIDES) {
        throw new Error(`Lados do dado inválidos: d${sides}`);
      }
      diceCount += 1;
      const rolls: number[] = [];
      for (let i = 0; i < count; i += 1) {
        const roll = Math.floor(rng() * sides) + 1;
        rolls.push(roll);
        allRolls.push(roll);
      }
      if (count === 1 && sides === 20 && diceCount === 1) {
        hasSingleD20 = true;
        singleD20Roll = rolls[0];
      } else {
        hasSingleD20 = false;
      }
      const sum = rolls.reduce((acc, n) => acc + n, 0);
      diceDisplayParts.push(`${count}d${sides}[${rolls.join(',')}]`);
      return `${sum}`;
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro na rolagem';
    return {
      ok: false,
      total: 0,
      resolvedExpression: substituted,
      breakdown: message,
      rolls: allRolls,
      error: message,
    };
  }

  const evalResult = evaluateFormula(mathExpr, vars, false);
  if (!evalResult.ok) {
    return {
      ok: false,
      total: 0,
      resolvedExpression: substituted,
      breakdown: evalResult.error ?? 'Erro na rolagem',
      rolls: allRolls,
      error: evalResult.error,
    };
  }

  const prettyResolved = mathExpr
    .replace(/\+\s*\(-(\d+)\)/g, '- $1')
    .replace(/\+\s*-(\d+)/g, '- $1')
    .replace(/\s+/g, ' ')
    .trim();

  const prettyFormula = substituted
    .replace(/\+\s*\(-(\d+)\)/g, '- $1')
    .replace(/\+\s*-(\d+)/g, '- $1')
    .replace(/\s+/g, ' ')
    .trim();

  const breakdown =
    diceDisplayParts.length > 0
      ? `${diceDisplayParts.join(' + ')} → ${prettyResolved}`
      : prettyResolved;

  return {
    ok: true,
    total: Math.round(evalResult.value),
    resolvedExpression: prettyFormula,
    breakdown,
    rolls: allRolls,
    isCritical: hasSingleD20 && singleD20Roll === 20,
    isFumble: hasSingleD20 && singleD20Roll === 1,
  };
}
