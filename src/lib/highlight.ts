/**
 * Tiny pure syntax tokenizer for the file editor overlay (yaml / json / properties / toml).
 * Invariant: concatenating every token's text yields exactly the input (so the overlay lines up with the textarea).
 */

export type HlLang = "yaml" | "json" | "properties" | "toml";
export type TokenType = "key" | "string" | "number" | "bool" | "comment" | "punct" | "section" | "plain";
export type Token = { type: TokenType; text: string };

export function detectLang(filename: string): HlLang | null {
  const ext = /\.([a-z0-9]+)$/i.exec(filename)?.[1]?.toLowerCase();
  if (ext === "yml" || ext === "yaml") return "yaml";
  if (ext === "json" || ext === "mcmeta") return "json";
  if (ext === "properties") return "properties";
  if (ext === "toml") return "toml";
  return null;
}

const BOOL_NULL = /^(true|false|yes|no|on|off|null|~)$/i;
const NUMBER = /^[-+]?(\d[\d_]*)(\.\d+)?([eE][-+]?\d+)?$/;

/** Classify a bare scalar value. */
function scalar(text: string): TokenType {
  const t = text.trim();
  if (!t) return "plain";
  if (BOOL_NULL.test(t)) return "bool";
  if (NUMBER.test(t) || /^0x[0-9a-f]+$/i.test(t)) return "number";
  if (/^(".*"|'.*')$/s.test(t)) return "string";
  return "plain";
}

function push(out: Token[], type: TokenType, text: string) {
  if (!text) return;
  const last = out[out.length - 1];
  if (last && last.type === type) last.text += text;
  else out.push({ type, text });
}

/** Split a value string into leading whitespace, the scalar, and a trailing "# comment" (when preceded by whitespace). */
function valueTokens(out: Token[], value: string, commentChar: "#" | "!" | null) {
  let body = value;
  let comment = "";
  if (commentChar) {
    let quote: string | null = null;
    for (let i = 0; i < value.length; i++) {
      const c = value[i];
      if (quote) {
        if (c === "\\" && quote === '"') i++;
        else if (c === quote) quote = null;
      } else if (c === '"' || c === "'") quote = c;
      else if (c === commentChar && (i === 0 || /\s/.test(value[i - 1]))) {
        body = value.slice(0, i);
        comment = value.slice(i);
        break;
      }
    }
  }
  const lead = /^\s*/.exec(body)![0];
  const trail = /\s*$/.exec(body.slice(lead.length))![0];
  const core = body.slice(lead.length, body.length - trail.length);
  push(out, "plain", lead);
  if (core) {
    // inline flow collections: [a, b] / {a: 1}
    if (/^[[{]/.test(core)) flowTokens(out, core);
    else push(out, scalar(core), core);
  }
  push(out, "plain", trail);
  push(out, "comment", comment);
}

function flowTokens(out: Token[], text: string) {
  const re = /("(?:[^"\\]|\\.)*"|'[^']*')|([[\]{},:])|([^\s[\]{},:"']+)|(\s+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m[1]) push(out, "string", m[1]);
    else if (m[2]) push(out, "punct", m[2]);
    else if (m[3]) push(out, scalar(m[3]), m[3]);
    else push(out, "plain", m[4]);
  }
}

function yamlLine(out: Token[], line: string) {
  if (/^\s*#/.test(line)) return push(out, "comment", line);
  if (/^(---|\.\.\.)\s*$/.test(line)) return push(out, "punct", line);
  const m = /^(\s*(?:-\s+)*)((?:"(?:[^"\\]|\\.)*"|'[^']*'|[^\s:#'"][^:#]*?))(\s*:)(?=\s|$)(.*)$/.exec(line);
  if (m) {
    const [, lead, key, colon, rest] = m;
    const dash = /^(\s*)((?:-\s+)*)$/.exec(lead);
    if (dash) {
      push(out, "plain", dash[1]);
      push(out, "punct", dash[2]);
    } else push(out, "plain", lead);
    push(out, "key", key);
    push(out, "punct", colon);
    return valueTokens(out, rest, "#");
  }
  const item = /^(\s*-\s+)(.*)$/.exec(line);
  if (item) {
    push(out, "punct", item[1]);
    return valueTokens(out, item[2], "#");
  }
  valueTokens(out, line, "#");
}

function propertiesLine(out: Token[], line: string) {
  if (/^\s*[#!]/.test(line)) return push(out, "comment", line);
  const m = /^(\s*)((?:\\.|[^=:\s\\])+)(\s*[=:]\s*|\s+)(.*)$/.exec(line);
  if (!m) return push(out, "plain", line);
  push(out, "plain", m[1]);
  push(out, "key", m[2]);
  push(out, "punct", m[3]);
  // value: no inline comments in .properties
  const v = m[4];
  push(out, scalar(v), v);
}

function tomlLine(out: Token[], line: string) {
  if (/^\s*#/.test(line)) return push(out, "comment", line);
  const sec = /^(\s*)(\[\[?[^\]]*\]\]?)(.*)$/.exec(line);
  if (sec) {
    push(out, "plain", sec[1]);
    push(out, "section", sec[2]);
    return valueTokens(out, sec[3], "#");
  }
  const m = /^(\s*)((?:"[^"]*"|'[^']*'|[A-Za-z0-9_.\-]+))(\s*=\s*)(.*)$/.exec(line);
  if (!m) return valueTokens(out, line, "#");
  push(out, "plain", m[1]);
  push(out, "key", m[2]);
  push(out, "punct", m[3]);
  valueTokens(out, m[4], "#");
}

/** JSON is tokenised across the whole text so strings keep their quotes and `"key":` is coloured as a key. */
function jsonTokens(out: Token[], text: string) {
  const re = /("(?:[^"\\\n]|\\.)*"?)|(-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?)\b|\b(true|false|null)\b|([{}[\],:])|(\/\/[^\n]*)|([^\S\n]+|\n)|([^"\-\d{}[\],:\s/tfn]+|[\s\S])/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m[1] !== undefined) {
      const after = text.slice(re.lastIndex).match(/^\s*:/);
      push(out, after ? "key" : "string", m[1]);
    } else if (m[2] !== undefined) push(out, "number", m[2]);
    else if (m[3] !== undefined) push(out, "bool", m[3]);
    else if (m[4] !== undefined) push(out, "punct", m[4]);
    else if (m[5] !== undefined) push(out, "comment", m[5]);
    else push(out, "plain", m[0]);
  }
}

export function tokenize(text: string, lang: HlLang): Token[] {
  const out: Token[] = [];
  if (lang === "json") {
    jsonTokens(out, text);
    return out;
  }
  const lines = text.split("\n");
  const fn = lang === "yaml" ? yamlLine : lang === "properties" ? propertiesLine : tomlLine;
  lines.forEach((line, i) => {
    // keep a trailing \r (CRLF files) out of the matchers but inside the output
    const cr = line.endsWith("\r");
    fn(out, cr ? line.slice(0, -1) : line);
    push(out, "plain", (cr ? "\r" : "") + (i < lines.length - 1 ? "\n" : ""));
  });
  return out;
}

export const TOKEN_CLASS: Record<TokenType, string> = {
  key: "text-status-info",
  string: "text-status-online",
  number: "text-status-pending",
  bool: "text-status-pending",
  comment: "text-text-muted italic",
  punct: "text-text-muted",
  section: "text-status-pending font-semibold",
  plain: "text-text-primary",
};
