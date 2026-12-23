// a tool result goes to the model whole or not at all: slicing the JSON at 30,000 characters used to end
// mid-record. shrink the lists inside it from the end instead, and say what was left out
const TOOL_RESULT_MAX = 30000;

export function fitResult(result) {
  const text = JSON.stringify(result);
  if (text.length <= TOOL_RESULT_MAX) return text;
  if (typeof result === 'string') return JSON.stringify(`${result.slice(0, TOOL_RESULT_MAX - 24)}…[truncated]`);
  const copy = JSON.parse(text);
  const lists = [];
  const collect = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) lists.push(node);
    Object.values(node).forEach(collect);
  };
  collect(copy);
  let size = text.length;
  // the margin covers the truncated marker added below, so the shrunk copy itself still fits
  while (size > TOOL_RESULT_MAX - 32) {
    const list = lists.reduce((biggest, each) => (each.length > (biggest?.length ?? 0) ? each : biggest), null);
    if (!list?.length) break;
    size -= JSON.stringify(list.pop()).length + 1;
  }
  const shrunk = JSON.stringify(Array.isArray(copy) ? { truncated: true, results: copy } : { ...copy, truncated: true });
  if (shrunk.length <= TOOL_RESULT_MAX) return shrunk;
  // one field is bigger than the whole budget on its own: a labelled preview beats a cut record
  return JSON.stringify({ truncated: true, preview: text.slice(0, TOOL_RESULT_MAX - 64) });
}
