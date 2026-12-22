// Getting the map library and the country shapes over a bad connection.
// Mirrored inline in play.html ("Mirror of src/load.js"): edit one, edit both.
//
// A first visit has nothing cached, so one dropped or stalled request used to
// end the game before it began. Here each file gets several goes: our own
// copy, our own copy again, the public CDN, then ours once more.

export const LOAD_WAITS = [0, 800, 2000, 4000];   // ms before each go
export const LOAD_STALL_MS = 12000;               // this long with no new bytes is a dead request

// Reads a whole file as text. The limit is on silence, not on total time, so
// a slow connection that is still delivering is left to finish. `fresh` skips
// the browser's cache, in case a half-finished copy is what went wrong.
export async function fetchText(url, { fresh = false, stallMs = LOAD_STALL_MS, fetchFn = fetch } = {}) {
  const ctl = new AbortController();
  let timer;
  let dead;
  const stalled = new Promise((_, reject) => { dead = reject; });
  stalled.catch(() => {});
  const alive = () => {
    clearTimeout(timer);
    timer = setTimeout(() => { dead(new Error(`stalled: ${url}`)); ctl.abort(); }, stallMs);
  };
  const next = (p) => Promise.race([p, stalled]);
  alive();
  try {
    const res = await next(fetchFn(url, { signal: ctl.signal, ...(fresh ? { cache: 'reload' } : {}) }));
    if (!res.ok) throw new Error(`${res.status} from ${url}`);
    if (!res.body || !res.body.getReader) return await next(res.text());
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let text = '';
    for (;;) {
      alive();
      const { done, value } = await next(reader.read());
      if (done) return text + dec.decode();
      text += dec.decode(value, { stream: true });
    }
  } finally {
    clearTimeout(timer);
  }
}

// Runs load(url, attempt) until one works. `own` is our copy, `cdn` the public one.
export async function loadWithRetry(own, cdn, load, { waits = LOAD_WAITS, onRetry = () => {} } = {}) {
  const urls = [own, own, cdn, own];
  let lastErr;
  for (let i = 0; i < urls.length; i++) {
    if (i) onRetry(i);
    if (waits[i]) await new Promise(r => setTimeout(r, waits[i]));
    try { return await load(urls[i], i); } catch (e) { lastErr = e; }
  }
  throw lastErr;
}
