export function anyOf(list) {
  return list[Math.floor(Math.random() * list.length)];
}

// takes what it picks out of the list
export function pickFrom(list) {
  return list.splice(Math.floor(Math.random() * list.length), 1)[0];
}

// draws from what load() resolves to with no repeats until all of it's been drawn, then starts over.
// loads the first time, again after a failure, and again once it's maxHours old
export function bag(load, maxHours = Infinity) {
  let all;
  let loadedAt;
  let unseen = [];
  return async () => {
    if (!all || Date.now() - loadedAt > maxHours * 60 * 60 * 1000) {
      all = load();
      loadedAt = Date.now();
      unseen = [];
      all.catch(() => { all = null; });
    }
    if (!unseen.length) unseen = [...await all];
    return pickFrom(unseen);
  };
}
