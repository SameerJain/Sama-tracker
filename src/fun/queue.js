import { state, save } from '../store.js';

// the finished posts of one queue in state.funQueue. a failed save only costs the queue surviving a restart
function savedPosts(name, size) {
  const all = () => state.funQueue[name] ?? [];

  function replace(entries) {
    try {
      state.funQueue[name] = entries;
      save();
    } catch (err) {
      console.error(`${name} queued post save failed:`, err.message);
    }
  }

  const has = (id) => all().some((each) => each.id === id);
  return {
    all,
    replace,
    // a retry after a save failure shouldn't pile up the same post
    add: (entry) => replace((has(entry.id) ? all() : [...all(), entry]).slice(-size)),
    remove: (id) => has(id) && replace(all().filter((each) => each.id !== id)),
  };
}

// posts made ahead of time so a command replies right away, kept full for busy servers. finished ones are saved
// under the command's name, without their file bytes, so a restart serves them instead of throwing away paid-for
// posts. make() resolves to a new post, toSaved(post) is the part of it that gets saved, and fromSaved(entry) gets
// the post back from that, or null for an entry that can't be used anymore. while waits() is true none get made ahead
export function postQueue(name, { make, toSaved, fromSaved, size, waits = () => false }) {
  const queue = [];
  const saved = savedPosts(name, size);
  let nextId = 0;

  function add(id, post) {
    post.catch(() => {}); // handled in take
    queue.push({ id, post });
  }

  // the posts the run before this one saved. corrupt entries are dropped
  function restore() {
    const kept = [];
    for (const entry of saved.all().slice(-size)) {
      const post = typeof entry?.id === 'number' ? fromSaved(entry) : null;
      if (!post) continue;
      kept.push(entry);
      nextId = Math.max(nextId, entry.id + 1);
      add(entry.id, post);
    }
    if (kept.length !== saved.all().length) saved.replace(kept);
  }

  // saved once it's done, unless it was taken or handed over while it was still being made
  function queueUp(post) {
    const id = nextId++;
    add(id, post.then((done) => {
      if (queue.some((each) => each.id === id)) saved.add({ id, ...toSaved(done) });
      return done;
    }));
  }

  function fill() {
    if (state.emergency?.killed || waits()) return;
    while (queue.length < size) queueUp(make());
  }

  // the posts waiting here, oldest first, for another queue to use. this one forgets them unless they're kept
  function share(count, keep) {
    const given = queue.slice(0, Math.max(0, count));
    if (!keep) for (const { id } of queue.splice(0, given.length)) saved.remove(id);
    return given.map(({ post }) => post);
  }

  // fills the empty spots with another queue's waiting posts, each passed through change(post) on the way, like a
  // language switch rewriting them. keep leaves them there too, for a server still reading the old language
  function fillFrom(other, change, keep) {
    for (const post of other.share(size - queue.length, keep)) queueUp(post.then(change));
  }

  // every waiting post goes, saved ones too. ones still being made don't save either, since they're not in the queue
  function clear() {
    queue.length = 0;
    if (saved.all().length) saved.replace([]);
  }

  // one that failed gets made again now
  function take() {
    const { id, post } = queue.shift() ?? { post: make() };
    fill();
    return post.finally(() => saved.remove(id)).catch(make);
  }

  return { restore, fill, take, share, fillFrom, clear };
}
