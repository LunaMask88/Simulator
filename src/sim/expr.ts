/**
 * Safe, zero-eval recursive-descent expression parser and evaluator.
 * Supports:
 *   - Arithmetic: +, -, *, /, %
 *   - Comparisons: ==, !=, <, <=, >, >= (evaluate to 1 for true, 0 for false)
 *   - Logical: &&, ||, !
 *   - Ternary conditional: cond ? thenVal : elseVal
 *   - Parentheses, unary +/-, boolean literals (true -> 1, false -> 0)
 *   - Dotted identifiers (e.g. attr.priority, attr.orderValue)
 *   - Built-in pure math, branching & stochastic sampling functions:
 *     min, max, abs, round, floor, ceil, clamp, if, sqrt, pow, exp, log, ln,
 *     log10, sin, cos, mod, rand, random, uniform, exponential, expdist,
 *     normal, triangular
 */

export interface FormulaRng {
  next: () => number;
  nextOpen?: () => number;
}

type OpType =
  | '+'
  | '-'
  | '*'
  | '/'
  | '%'
  | '=='
  | '!='
  | '<'
  | '<='
  | '>'
  | '>='
  | '&&'
  | '||'
  | '!';

type Token =
  | { type: 'num'; value: number }
  | { type: 'ident'; value: string }
  | { type: 'op'; value: OpType }
  | { type: 'lparen' }
  | { type: 'rparen' }
  | { type: 'comma' }
  | { type: 'question' }
  | { type: 'colon' };

const ALLOWED_FUNCTIONS = new Set([
  'min',
  'max',
  'abs',
  'round',
  'floor',
  'ceil',
  'clamp',
  'if',
  'sqrt',
  'pow',
  'exp',
  'log',
  'ln',
  'log10',
  'sin',
  'cos',
  'mod',
  'rand',
  'random',
  'uniform',
  'exponential',
  'expdist',
  'normal',
  'triangular',
]);

const MAX_EXPR_LENGTH = 600;

function normalizeFunctionName(ident: string): string {
  if (ident.startsWith('Math.')) {
    return ident.slice(5);
  }
  return ident;
}

function tokenize(expr: string): Token[] {
  if (expr.length > MAX_EXPR_LENGTH) {
    throw new Error(`表达式过长（上限 ${MAX_EXPR_LENGTH} 字符）`);
  }
  const tokens: Token[] = [];
  let i = 0;

  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    const two = expr.slice(i, i + 2);
    if (
      two === '==' ||
      two === '!=' ||
      two === '<=' ||
      two === '>=' ||
      two === '&&' ||
      two === '||'
    ) {
      tokens.push({ type: 'op', value: two });
      i += 2;
      continue;
    }

    if (
      ch === '+' ||
      ch === '-' ||
      ch === '*' ||
      ch === '/' ||
      ch === '%' ||
      ch === '<' ||
      ch === '>' ||
      ch === '!'
    ) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'comma' });
      i++;
      continue;
    }
    if (ch === '?') {
      tokens.push({ type: 'question' });
      i++;
      continue;
    }
    if (ch === ':') {
      tokens.push({ type: 'colon' });
      i++;
      continue;
    }

    if (/[0-9.]/.test(ch)) {
      const start = i;
      let dots = 0;
      while (i < expr.length && /[0-9.]/.test(expr[i])) {
        if (expr[i] === '.') dots++;
        if (dots > 1) {
          throw new Error(`数字格式无效: "${expr.slice(start, i + 1)}"`);
        }
        i++;
      }
      const rawNum = expr.slice(start, i);
      if (rawNum === '.') {
        throw new Error('数字格式无效: "."');
      }
      const num = Number(rawNum);
      if (!Number.isFinite(num)) {
        throw new Error(`无效数字: "${rawNum}"`);
      }
      tokens.push({ type: 'num', value: num });
      continue;
    }

    if (/[a-zA-Z_]/.test(ch)) {
      const start = i;
      while (i < expr.length && /[a-zA-Z0-9_.]/.test(expr[i])) {
        i++;
      }
      const ident = expr.slice(start, i);
      if (ident.endsWith('.') || ident.includes('..')) {
        throw new Error(`变量名格式无效: "${ident}"`);
      }
      tokens.push({ type: 'ident', value: ident });
      continue;
    }

    throw new Error(`公式包含不支持的字符: "${ch}"`);
  }
  return tokens;
}

function nextRand(rng?: FormulaRng): number {
  return rng ? rng.next() : Math.random();
}

function nextOpenRand(rng?: FormulaRng): number {
  if (rng?.nextOpen) return rng.nextOpen();
  const u = nextRand(rng);
  return u <= 1e-12 ? 1e-12 : u >= 1 - 1e-12 ? 1 - 1e-12 : u;
}

function callBuiltin(name: string, args: number[], rng?: FormulaRng): number {
  switch (name) {
    case 'min':
      if (args.length < 2) throw new Error('min() 至少需要 2 个参数');
      return Math.min(...args);
    case 'max':
      if (args.length < 2) throw new Error('max() 至少需要 2 个参数');
      return Math.max(...args);
    case 'abs':
      if (args.length !== 1) throw new Error('abs() 需要 1 个参数');
      return Math.abs(args[0]);
    case 'round':
      if (args.length !== 1) throw new Error('round() 需要 1 个参数');
      return Math.round(args[0]);
    case 'floor':
      if (args.length !== 1) throw new Error('floor() 需要 1 个参数');
      return Math.floor(args[0]);
    case 'ceil':
      if (args.length !== 1) throw new Error('ceil() 需要 1 个参数');
      return Math.ceil(args[0]);
    case 'clamp':
      if (args.length !== 3) throw new Error('clamp(x, lo, hi) 需要 3 个参数');
      return Math.max(args[1], Math.min(args[2], args[0]));
    case 'if':
      if (args.length !== 3) throw new Error('if(条件, 成立值, 否则值) 需要 3 个参数');
      return args[0] !== 0 ? args[1] : args[2];
    case 'sqrt':
      if (args.length !== 1) throw new Error('sqrt(x) 需要 1 个参数');
      return Math.sqrt(Math.max(0, args[0]));
    case 'pow':
      if (args.length !== 2) throw new Error('pow(base, exp) 需要 2 个参数');
      return Math.pow(args[0], args[1]);
    case 'exp':
      if (args.length !== 1) throw new Error('exp(x) 需要 1 个参数');
      return Math.exp(Math.min(20, Math.max(-20, args[0])));
    case 'log':
    case 'ln':
      if (args.length !== 1) throw new Error(`${name}(x) 需要 1 个参数`);
      return Math.log(Math.max(1e-12, args[0]));
    case 'log10':
      if (args.length !== 1) throw new Error('log10(x) 需要 1 个参数');
      return Math.log10(Math.max(1e-12, args[0]));
    case 'sin':
      if (args.length !== 1) throw new Error('sin(x) 需要 1 个参数');
      return Math.sin(args[0]);
    case 'cos':
      if (args.length !== 1) throw new Error('cos(x) 需要 1 个参数');
      return Math.cos(args[0]);
    case 'mod':
      if (args.length !== 2) throw new Error('mod(a, b) 需要 2 个参数');
      return Math.abs(args[1]) < 1e-12 ? 0 : args[0] % args[1];
    case 'rand':
    case 'random':
      if (args.length !== 0) throw new Error(`${name}() 不需要参数`);
      return nextRand(rng);
    case 'uniform': {
      if (args.length !== 2) throw new Error('uniform(min, max) 需要 2 个参数');
      const lo = Math.min(args[0], args[1]);
      const hi = Math.max(args[0], args[1]);
      return lo + (hi - lo) * nextRand(rng);
    }
    case 'exponential':
    case 'expdist': {
      if (args.length !== 1) throw new Error(`${name}(mean) 需要 1 个参数`);
      const mean = Math.max(1e-6, args[0]);
      return -mean * Math.log(nextOpenRand(rng));
    }
    case 'normal': {
      if (args.length !== 2) throw new Error('normal(mean, stdDev) 需要 2 个参数');
      const mean = args[0];
      const sd = Math.max(0, args[1]);
      const u1 = nextOpenRand(rng);
      const u2 = nextRand(rng);
      const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      return mean + z * sd;
    }
    case 'triangular': {
      if (args.length !== 3) throw new Error('triangular(min, mode, max) 需要 3 个参数');
      const a = Math.min(args[0], args[2]);
      const b = Math.max(args[0], args[2]);
      const c = Math.min(b, Math.max(a, args[1]));
      if (b === a) return a;
      const u = nextRand(rng);
      const fc = (c - a) / (b - a);
      if (u < fc) {
        return a + Math.sqrt(u * (b - a) * (c - a));
      }
      return b - Math.sqrt((1 - u) * (b - a) * (b - c));
    }
    default:
      throw new Error(`不支持的函数: "${name}()"`);
  }
}

export interface EvalOptions {
  allowUnknownAttr?: boolean;
  rng?: FormulaRng;
}

export function evaluateSafeFormula(
  expr: string,
  variables: Record<string, number>,
  options: EvalOptions = {}
): number {
  const trimmed = expr.trim();
  if (!trimmed) {
    throw new Error('公式不能为空');
  }
  const tokens = tokenize(trimmed);
  let pos = 0;

  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  const parseTernary = (): number => {
    const cond = parseOr();
    if (peek()?.type === 'question') {
      consume(); // '?'
      const thenVal = parseTernary();
      if (peek()?.type !== 'colon') {
        throw new Error('三元条件缺少 ":"');
      }
      consume(); // ':'
      const elseVal = parseTernary();
      return cond !== 0 ? thenVal : elseVal;
    }
    return cond;
  };

  const parseOr = (): number => {
    let left = parseAnd();
    while (peek()?.type === 'op' && (peek() as { value: OpType }).value === '||') {
      consume();
      const right = parseAnd();
      left = left !== 0 || right !== 0 ? 1 : 0;
    }
    return left;
  };

  const parseAnd = (): number => {
    let left = parseComparison();
    while (peek()?.type === 'op' && (peek() as { value: OpType }).value === '&&') {
      consume();
      const right = parseComparison();
      left = left !== 0 && right !== 0 ? 1 : 0;
    }
    return left;
  };

  const parseComparison = (): number => {
    let left = parseAddSub();
    while (
      peek()?.type === 'op' &&
      ['==', '!=', '<', '<=', '>', '>='].includes((peek() as { value: string }).value)
    ) {
      const op = (
        consume() as { type: 'op'; value: '==' | '!=' | '<' | '<=' | '>' | '>=' }
      ).value;
      const right = parseAddSub();
      switch (op) {
        case '==':
          left = Math.abs(left - right) < 1e-9 ? 1 : 0;
          break;
        case '!=':
          left = Math.abs(left - right) >= 1e-9 ? 1 : 0;
          break;
        case '<':
          left = left < right ? 1 : 0;
          break;
        case '<=':
          left = left <= right + 1e-9 ? 1 : 0;
          break;
        case '>':
          left = left > right ? 1 : 0;
          break;
        case '>=':
          left = left >= right - 1e-9 ? 1 : 0;
          break;
      }
    }
    return left;
  };

  const parseAddSub = (): number => {
    let left = parseMulDiv();
    while (
      peek()?.type === 'op' &&
      ((peek() as { value: string }).value === '+' ||
        (peek() as { value: string }).value === '-')
    ) {
      const op = (consume() as { type: 'op'; value: '+' | '-' }).value;
      const right = parseMulDiv();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  };

  const parseMulDiv = (): number => {
    let left = parseFactor();
    while (
      peek()?.type === 'op' &&
      ((peek() as { value: string }).value === '*' ||
        (peek() as { value: string }).value === '/' ||
        (peek() as { value: string }).value === '%')
    ) {
      const op = (consume() as { type: 'op'; value: '*' | '/' | '%' }).value;
      const right = parseFactor();
      if (op === '*') {
        left = left * right;
      } else if (op === '/') {
        left = Math.abs(right) < 1e-12 ? (left >= 0 ? 1e9 : -1e9) : left / right;
      } else {
        left = Math.abs(right) < 1e-12 ? 0 : left % right;
      }
    }
    return left;
  };

  const parseFactor = (): number => {
    const tok = peek();
    if (!tok) {
      throw new Error('公式不完整，缺少运算项');
    }
    if (tok.type === 'op' && (tok.value === '+' || tok.value === '-' || tok.value === '!')) {
      consume();
      const val = parseFactor();
      if (tok.value === '-') return -val;
      if (tok.value === '!') return val === 0 ? 1 : 0;
      return val;
    }
    if (tok.type === 'num') {
      consume();
      return tok.value;
    }
    if (tok.type === 'ident') {
      consume();
      if (peek()?.type === 'lparen') {
        const fnName = normalizeFunctionName(tok.value);
        if (!ALLOWED_FUNCTIONS.has(fnName)) {
          throw new Error(`不支持的函数: "${tok.value}()"`);
        }
        consume(); // '('
        const args: number[] = [];
        if (peek()?.type !== 'rparen') {
          args.push(parseTernary());
          while (peek()?.type === 'comma') {
            consume();
            args.push(parseTernary());
          }
        }
        if (peek()?.type !== 'rparen') {
          throw new Error(`函数 "${tok.value}()" 缺少右括号 ")"`);
        }
        consume();
        return callBuiltin(fnName, args, options.rng);
      }

      if (tok.value === 'true') return 1;
      if (tok.value === 'false') return 0;

      if (tok.value in variables) {
        return variables[tok.value];
      }
      if (options.allowUnknownAttr && tok.value.startsWith('attr.')) {
        return 0;
      }
      throw new Error(`未知变量: "${tok.value}"`);
    }
    if (tok.type === 'lparen') {
      consume();
      const inner = parseTernary();
      if (peek()?.type !== 'rparen') {
        throw new Error('括号不匹配，缺少右括号 ")"');
      }
      consume();
      return inner;
    }
    throw new Error('公式语法错误');
  };

  const result = parseTernary();
  if (pos < tokens.length) {
    throw new Error('公式尾部存在多余的符号或运算项');
  }
  if (!Number.isFinite(result)) {
    throw new Error('公式计算结果超出有限数值范围');
  }
  return result;
}

export function validateSafeFormula(
  expr: string,
  knownVarNames: string[] = [],
  options: EvalOptions = {}
): string | null {
  const sample: Record<string, number> = {};
  for (const name of knownVarNames) {
    sample[name] = 10;
  }
  try {
    evaluateSafeFormula(expr, sample, options);
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : '公式无效';
  }
}

export function extractReferencedIdentifiers(expr: string): string[] {
  try {
    const tokens = tokenize(expr);
    const out = new Set<string>();
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (tok.type !== 'ident') continue;
      if (tokens[i + 1]?.type === 'lparen') continue; // function call
      if (tok.value === 'true' || tok.value === 'false') continue;
      out.add(tok.value);
    }
    return Array.from(out);
  } catch {
    return [];
  }
}
