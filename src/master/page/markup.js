// html as text. a start.gg tag or a discord name can be anything someone typed, so every value put into markup`` is
// escaped. only what markup`` made goes in as it is. a list is joined up, and false or undefined leaves nothing behind
class Markup {
  constructor(html) {
    this.html = html;
  }
  toString() {
    return this.html;
  }
}

export const escapeHtml = (text) =>
  String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

function put(value) {
  if (value instanceof Markup) return value.html;
  if (Array.isArray(value)) return value.map(put).join('');
  return value === false ? '' : escapeHtml(value);
}

// a line break in the middle of a sentence is a space. one beside a tag or a value only lays out the code
const unwrap = (literal) =>
  literal.replace(/\s*\n\s*/g, (gap, at) => {
    const before = literal[at - 1] ?? '>';
    const after = literal[at + gap.length] ?? '<';
    return before === '>' || after === '<' ? '' : ' ';
  });

export const markup = (literals, ...values) => new Markup(String.raw({ raw: literals.map(unwrap) }, ...values.map(put)));

// for text that was escaped before its own tags went in, like a reply's markdown
export const alreadyEscaped = (html) => new Markup(html);

// ` name="value"` for each one. true writes only the name, and false or undefined leaves it out
export const attributes = (values) =>
  Object.entries(values)
    .filter(([, value]) => value !== undefined && value !== false)
    .map(([name, value]) => (value === true ? markup` ${name}` : markup` ${name}="${value}"`));
