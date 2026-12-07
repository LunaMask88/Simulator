/**
 * Safe, zero-eval recursive-descent expression parser and evaluator.
 * Supports:
 *   - Arithmetic: +, -, *, /
 *   - Comparisons: ==, !=, <, <=, >, >= (evaluate to 1 for true, 0 for false)
 *   - Parentheses and unary +/-
 *   - Dotted identifiers (e.g. attr.priority, attr.orderValue)
 *   - Built-in pure math & branching functions:
 *     min(a, b, ...), max(a, b, ...), abs(x), round(x), floor(x), ceil(x),
 *     clamp(x, lo, hi), if(cond, thenVal, elseVal)
 */

type Token =
  | { type: 'num'; value: number }
  | { type: 'ident'; value: string }
  | { type: 'op'; value: '+' | '-' | '*' | '/' | '==' | '!=' | '<' | '<=' | '>' | '>=' }
  | { type: 'lparen' }
  | { type: 'rparen' }
  | { type: 'comma' };

const ALLOWED_FUNCTIONS = new Set([
  'min',
  'max',
  'abs',
  'round',
  'floor',
  'ceil',
  'clamp',
  'if',
]);

const MAX_EXPR_LENGTH = 400;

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
    if (two === '==' || two === '!=' || two === '<=' || two === '>=') {
      tokens.push({ type: 'op', value: two });
      i += 2;
      continue;
    }

    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '<' || ch === '>') {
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
      const num = Number(expr.slice(start, i));
      if (!Number.isFinite(num)) {
        throw new Error(`无效数字: "${expr.slice(start, i)}"`);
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

function callBuiltin(name: string, args: number[]): number {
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
    default:
      throw new Error(`不支持的函数: "${name}()"`);
  }
}

export interface EvalOptions {
  allowUnknownAttr?: boolean;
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

  const parseComparison = (): number => {
    let left = parseAddSub();
    while (
      peek()?.type === 'op' &&
      ['==', '!=', '<', '<=', '>', '>='].includes((peek() as { value: string }).value)
    ) {
      const op = (consume() as { type: 'op'; value: '==' | '!=' | '<' | '<=' | '>' | '>=' }).value;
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
      ((peek() as { value: string }).value === '+' || (peek() as { value: string }).value === '-')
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
      ((peek() as { value: string }).value === '*' || (peek() as { value: string }).value === '/')
    ) {
      const op = (consume() as { type: 'op'; value: '*' | '/' }).value;
      const right = parseFactor();
      if (op === '*') {
        left = left * right;
      } else {
        left = Math.abs(right) < 1e-12 ? (left >= 0 ? 1e9 : -1e9) : left / right;
      }
    }
    return left;
  };

  const parseFactor = (): number => {
    const tok = peek();
    if (!tok) {
      throw new Error('公式不完整，缺少运算项');
    }
    if (tok.type === 'op' && (tok.value === '+' || tok.value === '-')) {
      consume();
      const val = parseFactor();
      return tok.value === '-' ? -val : val;
    }
    if (tok.type === 'num') {
      consume();
      return tok.value;
    }
    if (tok.type === 'ident') {
      consume();
      if (peek()?.type === 'lparen') {
        if (!ALLOWED_FUNCTIONS.has(tok.value)) {
          throw new Error(`不支持的函数: "${tok.value}()"`);
        }
        consume(); // '('
        const args: number[] = [];
        if (peek()?.type !== 'rparen') {
          args.push(parseComparison());
          while (peek()?.type === 'comma') {
            consume();
            args.push(parseComparison());
          }
        }
        if (peek()?.type !== 'rparen') {
          throw new Error(`函数 "${tok.value}()" 缺少右括号 ")"`);
        }
        consume();
        return callBuiltin(tok.value, args);
      }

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
      const inner = parseComparison();
      if (peek()?.type !== 'rparen') {
        throw new Error('括号不匹配，缺少右括号 ")"');
      }
      consume();
      return inner;
    }
    throw new Error('公式语法错误');
  };

  const result = parseComparison();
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
