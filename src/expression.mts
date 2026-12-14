import { objectKeys, originalCount, type Container } from "./document.mjs";

// Parse a small expression grammar into predicates. No dynamic code generation,
// ambient globals, prototype lookup, or calls to functions supplied by the data.
export const MAX_INPUT = 2048;
const tokenPattern = /\s+|[a-zA-Z_$][\w$]*|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\+\+|--|===|!==|==|!=|=>|>=|<=|&&|\|\||\?\?|\?\.|\*\*|./gs;

export function* tokenize(source: string) {
  for (const match of source.matchAll(tokenPattern)) {
    const text = match[0];
    const color = /^['"]/.test(text) ? "green" : /^(\d|\.\d)/.test(text) ? "number"
      : /^(true|false|null|undefined|typeof|\$item|\$index|\$key)$/.test(text) ? "purple"
      : /^[\w$]/.test(text) ? "accent" : "ink";
    yield { text, color, position: match.index };
  }
}

type Scope = { item: unknown; key: string | number; index: number; remaining: number; locals: Map<string, unknown> };
type Read = (scope: Scope) => any;
const precedence = ["??", "||", "&&", "=== !== == !=", "< > <= >=", "+ -", "* / %", "**"]
  .flatMap((group, i) => group.split(" ").map(op => [op, i + 1] as const));
const priority = new Map(precedence);
const literals = new Map<string, unknown>([["true", true], ["false", false], ["null", null], ["undefined", undefined]]);

function spend(scope: Scope, cost = 1) {
  if ((scope.remaining -= cost) < 0) throw Error("Per-item work limit exceeded");
}

// Keep implicit coercion away from containers (including deeply nested arrays).
function scalar(value: any) {
  if (typeof value === "string" && value.length > 65536) throw Error("String exceeds 65,536 characters");
  return value !== null && typeof value === "object" ? undefined : value;
}

function property(value: any, key: unknown) {
  if (value == null || (typeof key !== "string" && typeof key !== "number")) return undefined;
  return Object.hasOwn(value, key) ? value[key] : undefined;
}

function binary(op: string, a: Read, b: Read): Read {
  return scope => {
    const x = a(scope);
    if (op === "&&") return x && b(scope);
    if (op === "||") return x || b(scope);
    if (op === "??") return x ?? b(scope);
    const y = b(scope);
    if (op === "===") return x === y;
    if (op === "!==") return x !== y;
    if (op === "==" || op === "!=") {
      const equal = (x !== null && typeof x === "object") || (y !== null && typeof y === "object")
        ? x === y : x == y;
      return op === "==" ? equal : !equal;
    }
    const l = scalar(x), r = scalar(y);
    switch (op) {
      case ">": return l > r;
      case ">=": return l >= r;
      case "<": return l < r;
      case "<=": return l <= r;
      case "+": return scalar(l + r);
      case "-": return l - r;
      case "*": return l * r;
      case "/": return l / r;
      case "%": return l % r;
      case "**": return l ** r;
    }
  };
}

type Builtin = (...args: any[]) => unknown;
const builtins = new Map<string, Builtin>([
  ["Number", x => Number(scalar(x))], ["String", x => String(scalar(x))], ["Boolean", Boolean],
  ["Array.isArray", Array.isArray], ["Number.isFinite", Number.isFinite],
  ["Number.isInteger", Number.isInteger], ["Number.isNaN", Number.isNaN],
  ["Date.parse", x => Date.parse(scalar(x))],
  ["Object.hasOwn", (x, k) => x != null && Object.hasOwn(x, scalar(k))],
  ["Object.keys", x => {
    if (x == null) return undefined;
    if ((Array.isArray(x) || typeof x === "string") && x.length > 10000) throw Error("Too many keys");
    const keys = Object.keys(x);
    if (keys.length > 10000) throw Error("Too many keys");
    return keys;
  }],
]);
for (const method of ["abs", "round", "floor", "ceil", "min", "max", "trunc"] as const) {
  builtins.set("Math." + method, (...args) => (Math[method] as Builtin)(...args.map(scalar)));
}

const methods = ["includes", "indexOf", "startsWith", "endsWith", "toLowerCase", "toUpperCase", "trim", "slice"] as const;

function callMethod(scope: Scope, value: unknown, method: typeof methods[number], args: Read[]) {
  if (typeof value === "string") {
    spend(scope, 1 + (value.length >>> 8));
    scalar(value);
    return scalar(Reflect.apply(String.prototype[method], value, args.map(arg => scalar(arg(scope)))));
  }
  if (Array.isArray(value) && (method === "includes" || method === "indexOf")) {
    spend(scope, value.length);
    return value[method](args[0]?.(scope), scalar(args[1]?.(scope)));
  }
  return undefined;
}

function iterate(receiver: Read, method: string, name: string, predicate: Read): Read {
  return scope => {
    const array = receiver(scope);
    if (!Array.isArray(array)) return undefined;
    const every = method === "every";
    const had = scope.locals.has(name), previous = scope.locals.get(name);
    try {
      for (const entry of array) {
        spend(scope);
        scope.locals.set(name, entry);
        if (!!predicate(scope) !== every) return !every;
      }
      return every;
    } finally {
      if (had) scope.locals.set(name, previous);
      else scope.locals.delete(name);
    }
  };
}

export function compile(source: string) {
  if (source.length > MAX_INPUT) throw Error("Expression exceeds 2,048 characters");
  const tokens = [...tokenize(source)].filter(t => t.text.trim());
  if (tokens.length > 256) throw Error("Expression exceeds 256 tokens");
  let cursor = 0;
  const peek = () => tokens[cursor]?.text ?? "";
  function fail(message: string): never {
    throw Error(message + " at column " + ((tokens[cursor]?.position ?? source.length) + 1));
  }
  function accept(text: string) {
    if (peek() !== text) return false;
    cursor++;
    return true;
  }
  function expect(text: string) {
    if (!accept(text)) fail("Expected " + text);
  }
  function identifier() {
    if (!/^[a-zA-Z_$]/.test(peek())) fail("Expected an identifier");
    return tokens[cursor++].text;
  }
  function list(end: string) {
    const entries: Read[] = [];
    if (!accept(end)) {
      do entries.push(expression()); while (accept(",") && peek() !== end);
      expect(end);
    }
    return entries;
  }
  function primary(): Read {
    const token = peek();
    if (accept("(")) {
      const inner = expression();
      expect(")");
      return inner;
    }
    if (accept("[")) {
      const entries = list("]");
      return scope => entries.map(read => read(scope));
    }
    if (accept("!") || accept("-") || accept("+") || accept("typeof")) {
      const arg = expression(9);
      return scope => {
        const value = arg(scope);
        return token === "!" ? !value : token === "typeof" ? typeof value
          : token === "-" ? -scalar(value) : +scalar(value);
      };
    }
    if (/^['"]/.test(token)) {
      if (token.length < 2) fail("Unclosed string");
      const value = JSON.parse(token.startsWith('"') ? token :
        '"' + token.slice(1, -1).replace(/\\'|"/g, c => c === '"' ? '\\"' : "'") + '"');
      cursor++;
      return () => value;
    }
    if (/^(\d|\.\d)/.test(token)) {
      cursor++;
      return () => Number(token);
    }
    if (!token) fail("Expected an expression");
    const name = identifier();
    if (/^(return|throw|if|else|for|while|do|break|continue|let|var|const|function|class|new|this|delete|void|try|catch|switch|import|export|debugger)$/.test(name)) {
      fail("Unsupported keyword " + name);
    }
    if (literals.has(name)) return () => literals.get(name);
    if (["Object", "Array", "Math", "Date", "Number"].includes(name) && accept(".")) {
      return builtin(name + "." + identifier());
    }
    if (peek() === "(") return builtin(name);
    return scope => scope.locals.has(name) ? scope.locals.get(name)
      : name === "$item" ? scope.item : name === "$index" ? scope.index : name === "$key" ? scope.key : property(scope.item, name);
  }
  function builtin(name: string): Read {
    const fn = builtins.get(name);
    if (!fn) return fail("Unsupported function " + name);
    expect("(");
    const args = list(")");
    return scope => {
      const values = args.map(arg => arg(scope));
      const result = fn(...values);
      if (Array.isArray(result)) spend(scope, result.length);
      return result;
    };
  }
  function member(receiver: Read): Read {
    const optional = accept("?.");
    if (accept("[")) {
      const key = expression();
      expect("]");
      return scope => property(receiver(scope), key(scope));
    }
    if (!optional) expect(".");
    const name = identifier();
    if (!accept("(")) return scope => property(receiver(scope), name);
    if (name === "some" || name === "every") {
      const grouped = accept("(");
      const param = identifier();
      if (grouped) expect(")");
      expect("=>");
      const predicate = expression();
      expect(")");
      return iterate(receiver, name, param, predicate);
    }
    const method = methods.find(m => m === name);
    if (!method) return fail("Unsupported method " + name);
    const args = list(")");
    return scope => callMethod(scope, receiver(scope), method, args);
  }
  function expression(min = 0): Read {
    let left = primary();
    while ([".", "?.", "["].includes(peek())) left = member(left);
    while ((priority.get(peek()) ?? -1) >= min) {
      const op = tokens[cursor++].text;
      left = binary(op, left, expression(priority.get(op)! + (op === "**" ? 0 : 1)));
    }
    if (!min && accept("?")) {
      const condition = left, yes = expression();
      expect(":");
      const no = expression();
      return scope => condition(scope) ? yes(scope) : no(scope);
    }
    return scope => { spend(scope); return left(scope); };
  }
  const predicate = expression();
  if (peek()) fail("Unexpected token " + peek());
  const scope: Scope = { item: null, key: 0, index: 0, remaining: 0, locals: new Map() };
  return (item: unknown, index: number, key: string | number = index) => {
    scope.item = item;
    scope.index = index;
    scope.key = key;
    scope.remaining = 20000;
    return !!predicate(scope);
  };
}

export async function scan(items: Container, source: string, signal: AbortSignal, report: (count: number) => void) {
  const test = compile(source);
  // Always scan the original children, even when replacing a zero-match filter.
  const keys = Array.isArray(items) ? undefined : objectKeys(items);
  const length = originalCount(items);
  let indices = new Uint32Array(Math.min(256, length));
  let size = 0;
  let deadline = performance.now() + 8;
  for (let i = 0; i < length; i++) {
    const value = Array.isArray(items) ? items[i] : items[keys![i]];
    if (test(value, i, keys?.[i])) {
      if (size === indices.length) {
        const next = new Uint32Array(Math.min(length, size * 2));
        next.set(indices);
        indices = next;
      }
      indices[size++] = i;
    }
    if (performance.now() >= deadline) {
      report(i + 1);
      await new Promise(resolve => setTimeout(resolve, 0));
      signal.throwIfAborted();
      deadline = performance.now() + 8;
    }
  }
  return indices.subarray(0, size);
}
