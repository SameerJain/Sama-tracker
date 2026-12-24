// keeps a script's log out of the test's own, and gives back what it said
export function quiet(t) {
  const said = [];
  const say = (...line) => said.push(line.map((each) => each?.message ?? each).join(' '));
  t.mock.method(console, 'log', say);
  t.mock.method(console, 'error', say);
  return said;
}
