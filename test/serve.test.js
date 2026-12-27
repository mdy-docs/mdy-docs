import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { serveSite } from '../src/serve.js';

const here = dirname(fileURLToPath(import.meta.url));
const exampleBlog = join(here, '..', 'examples', 'blog');
const exampleBlogStyleX = join(here, '..', 'examples', 'blog-style-x');

// The watch test edits content, so serve a throwaway copy of the example —
// blog-style-x copied alongside it as a real sibling (blog/main.mdy
// imports it as "../blog-style-x"), not just blog itself.
let tmpRoot;
let siteDir;
let site;
before(async () => {
  tmpRoot = await mkdtemp(join(tmpdir(), 'edubba-serve-'));
  siteDir = join(tmpRoot, 'blog');
  await cp(exampleBlog, siteDir, { recursive: true });
  await cp(exampleBlogStyleX, join(tmpRoot, 'blog-style-x'), { recursive: true });
  // The example has no static/ of its own, and some tests below put files there.
  await mkdir(join(siteDir, 'static'), { recursive: true });
  site = await serveSite(siteDir, { port: 0 });
});
after(async () => {
  await site.close();
  await rm(tmpRoot, { recursive: true, force: true });
});

const get = (path) => fetch(new URL(path, site.url));

/**
 * Edit a file and wait, as a browser would, for the reload that shows it:
 * hold an SSE connection, and on each ping fetch `page` until it matches.
 *
 * Not simply the first ping. The site is shared by this whole file and
 * other tests write into it, so a rebuild that an EARLIER change started
 * can ping after this one connects, and the page is then still the old one.
 */
async function editAndReload(file, text, page, expected) {
  const events = await get('/__mdy__/events');
  const reader = events.body.getReader();
  const decoder = new TextDecoder();
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no reload showed the edit to ${file} within 10s`)), 10_000);
  });
  const shown = (async () => {
    let buffer = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) throw new Error('SSE stream closed before a reload showed the edit');
      buffer += decoder.decode(value, { stream: true });
      const at = buffer.lastIndexOf('data: reload\n\n');
      if (at < 0) continue;
      buffer = buffer.slice(at + 'data: reload\n\n'.length);
      const html = await (await get(page)).text();
      if (expected.test(html)) return html;
    }
  })();
  shown.catch(() => {}); // if `late` wins, cancelling the reader ends this one too
  try {
    await writeFile(join(siteDir, file), text);
    return await Promise.race([shown, late]);
  } finally {
    clearTimeout(timer);
    await reader.cancel();
  }
}

test('serves rendered pages from memory, with the reload client injected', async () => {
  const res = await get('/');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  const html = await res.text();
  assert.match(html, /<title>Tablet House<\/title>/);
  assert.match(html, /EventSource\("\/__mdy__\/events"\)/);
});

test('slashless pretty URLs resolve', async () => {
  const res = await get('/posts/hello');
  assert.equal(res.status, 200);
  assert.match(await res.text(), /<h1 id="[^"]*">Hello world<\/h1>/);
});

test('static files come from static/ on disk', async () => {
  const res = await get('/style.css');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/css/);
  assert.match(await res.text(), /max-width/);
});

test('static/logo.png is served flattened at /logo.png; its metadata sidecar is not served at all', async () => {
  const logo = await get('/logo.png');
  assert.equal(logo.status, 200);
  assert.match(logo.headers.get('content-type'), /image\/png/);

  const sidecar = await get('/logo.png.mdy');
  assert.equal(sidecar.status, 404);
});

test('a static file can be asked for in part, which is what lets a video play and seek', async () => {
  await writeFile(join(siteDir, 'static', 'clip.mp4'), '0123456789');
  const ask = async (range, more = {}) => {
    const res = await fetch(new URL('/clip.mp4', site.url), { headers: { ...(range && { range }), ...more } });
    return [res.status, res.headers.get('content-range'), await res.text()];
  };

  const whole = await get('/clip.mp4');
  assert.equal(whole.headers.get('content-type'), 'video/mp4');
  assert.equal(whole.headers.get('accept-ranges'), 'bytes');
  assert.equal(whole.headers.get('content-length'), '10');
  assert.deepEqual(await ask(), [200, null, '0123456789']);

  assert.deepEqual(await ask('bytes=0-1'), [206, 'bytes 0-1/10', '01']);
  assert.deepEqual(await ask('bytes=4-'), [206, 'bytes 4-9/10', '456789']);
  assert.deepEqual(await ask('bytes=8-99'), [206, 'bytes 8-9/10', '89']);
  assert.deepEqual(await ask('bytes=-3'), [206, 'bytes 7-9/10', '789']);
  assert.deepEqual(await ask('bytes=-99'), [206, 'bytes 0-9/10', '0123456789']);

  assert.deepEqual(await ask('bytes=10-'), [416, 'bytes */10', '']);
  assert.deepEqual(await ask('bytes=-0'), [416, 'bytes */10', '']);

  // What a server may ignore, it answers whole.
  for (const range of ['bytes=5-2', 'bytes=-', 'bytes=0-1,4-5', 'lines=0-1']) {
    assert.deepEqual(await ask(range), [200, null, '0123456789'], range);
  }
  assert.deepEqual(await ask('bytes=0-1', { 'if-range': '"x"' }), [200, null, '0123456789']);
});

test("a file's type does not depend on the case of its extension", async () => {
  await writeFile(join(siteDir, 'static', 'PHOTO.JPG'), 'x');
  assert.equal((await get('/PHOTO.JPG')).headers.get('content-type'), 'image/jpeg');
});

test('the search index and widget script are both served', async () => {
  const index = await get('/search-index.json');
  assert.equal(index.status, 200);
  assert.match(index.headers.get('content-type'), /application\/json/);
  const records = await index.json();
  assert.ok(records.some((r) => r.url === '/posts/hello/'));

  const widget = await get('/search.js');
  assert.equal(widget.status, 200);
  assert.match(await widget.text(), /search-index\.json/);
});

test('unknown paths 404 (and still carry the reload client)', async () => {
  const res = await get('/no/such/page/');
  assert.equal(res.status, 404);
  assert.match(await res.text(), /EventSource/);
});

test('path traversal out of static/ is refused', async () => {
  const res = await fetch(new URL('/%2e%2e/site.yaml', site.url));
  assert.equal(res.status, 404);
});

test('editing content rebuilds and pings live-reload clients', async () => {
  const html = await editAndReload(
    'about.mdy',
    '+++\ntitle: About the tablet house\n+++\nRewritten while the server watched.\n',
    '/about/',
    /Rewritten while the server watched/
  );
  assert.match(html, /<h1 id="[^"]*">About the tablet house<\/h1>/);
  assert.match(html, /Rewritten while the server watched/);
});

test('editing one post rebuilds the whole script-defined site (no incremental reuse — see script-site.js)', async () => {
  // Unlike the conventional content/layouts/site.yaml pipeline, a
  // script-defined site (main.mdy, here) has no incremental cache — every
  // rebuild walks the whole directory and re-runs the entry from scratch
  // (src/script-site.js's own file-level comment). So editing ONE
  // post rebuilds EVERY output, not just that post's page.
  await editAndReload(
    join('posts', '2026-07-hello.mdy'),
    '+++\ntitle: Hello world\ndate: 2026-07-18\n+++\nEdited again, this time via serve.',
    '/posts/hello/',
    /Edited again, this time via serve/
  );

  assert.ok(site.stats.rebuilt.includes('posts/hello/index.html'));
  assert.equal(site.stats.reused.length, 0);
  // about/ WAS rewritten by the previous test — confirm the edit survived
  // this second, whole-site rebuild (nothing was silently dropped).
  const aboutHtml = await (await get('/about/')).text();
  assert.match(aboutHtml, /Rewritten while the server watched/);
});

test("onRebuild's info.changed lists the watched path(s) that triggered the rebuild", async () => {
  // A separate site instance (own tmp copy, own onRebuild) rather than
  // reusing the shared `site` above — the shared instance's onRebuild is
  // the default logger, and the previous tests already drove its own
  // rebuilds, so a fresh instance keeps this assertion isolated.
  const dir = await mkdtemp(join(tmpdir(), 'edubba-serve-changed-'));
  await cp(exampleBlog, dir, { recursive: true });

  const rebuilds = [];
  const changedSite = await serveSite(dir, {
    port: 0,
    onRebuild: (info) => rebuilds.push(info),
  });
  try {
    assert.equal(rebuilds.length, 1);
    assert.deepEqual(rebuilds[0].changed, []); // first build: nothing "changed", it just ran

    const changedPath = join('posts', '2026-07-hello.mdy');
    await writeFile(join(dir, changedPath), '+++\ntitle: Hello world\ndate: 2026-07-18\n+++\nEdited for the changed-path test.');

    await new Promise((resolve, reject) => {
      const started = Date.now();
      const check = () => {
        if (rebuilds.length > 1) return resolve();
        if (Date.now() - started > 10_000) return reject(new Error('no rebuild within 10s'));
        setTimeout(check, 50);
      };
      check();
    });

    assert.equal(rebuilds.length, 2);
    assert.deepEqual(rebuilds[1].changed, [changedPath]);
  } finally {
    await changedSite.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("onRebuild reports what the site would have published, unsent", async () => {
  // The dev server deliberately does not publish: there is no incremental
  // cache, so every save reruns the entry from scratch and anything that
  // went out would re-fire on every keystroke (src/publish.js). Dropping
  // them without a word, though, made $.publish look like it did nothing —
  // so they come back on the rebuild info instead.
  const dir = await mkdtemp(join(tmpdir(), 'mdy-serve-publish-'));
  await writeFile(
    join(dir, 'main.mdy'),
    '% $.publish("h", { n: 1 })\n% $.publish("h", { n: 2 })\n% $.emit("index.html", "hi")'
  );
  await writeFile(join(dir, 'h.mdy'), 'handler');

  const rebuilds = [];
  const site = await serveSite(dir, { port: 0, onRebuild: (info) => rebuilds.push(info) });
  try {
    assert.equal(rebuilds.length, 1);
    assert.deepEqual(rebuilds[0].messages.map((m) => m.name), ['h', 'h']);
    assert.deepEqual(rebuilds[0].messages.map((m) => m.data.n), [1, 2]);
  } finally {
    await site.close();
    await rm(dir, { recursive: true, force: true });
  }
});
