/**
 * Project icon discovery for one project directory.
 *
 * Goal: get *some* real artwork for as many projects as possible, and prefer the
 * artwork the project itself declares it uses. Everything here is read-only and
 * confined to the project directory.
 *
 * Sources, most authoritative first:
 *   1. An HTML entry (`index.html`, `public/index.html`, …) and any other
 *      `.html` at the root that declares `<link rel="icon">` / `apple-touch-icon`
 *      / `mask-icon`. This is what the project *says* its icon is, so it wins
 *      over guessing. Resolved against the HTML file's directory and the site
 *      root (so `/assets/icon.png` under `public/index.html` finds
 *      `public/assets/icon.png`).
 *   2. `manifest.json` / `site.webmanifest` `icons` (largest declared size),
 *      then `action.default_icon` / `browser_action.default_icon`.
 *   3. An explicit per-project override: `.dsh/icon.(svg|png|…)` or
 *      `dsh.icon.(svg|png|…)` at the root — a stable way for a project with
 *      artwork elsewhere to name its mark without code changes.
 *   4. Well-known paths at the root and under `public/`, `src/assets/`,
 *      `assets/`, `static/`, plus the Next.js app-router `icon.*` convention and
 *      Tauri (`src-tauri/icons`) assets. SVG ranks before PNG within a name
 *      family (a 32px PNG scaled into a 16px row turns to mush).
 *   5. A bounded recursive scan for images whose file name is a real "this is
 *      the mark" name — `logo`, `favicon`, `icon`, `brand`, `app-icon`, `mark`,
 *      `splash` — skipping build/install noise. Ranked so a shallow, brand-named,
 *      SVG/PNG wins over a deep, merely icon-shaped one. `public/icons/**`
 *      icon-pack entries are down-ranked, not banned, so the pack's own
 *      `logo`/`favicon` still resolves but a random `add.svg` does not.
 *   6. Loose logo/icon/favicon images in the project root (last resort).
 *
 * Formats a 16px row can paint directly: svg/png/webp/jpg/jpeg. `.ico` is
 * *accepted* as a source because favicon.ico is the single most common project
 * icon, but it is resolved to a renderable sibling when one exists (see
 * `resolveIco`); only when nothing else is available does the raw `.ico` win,
 * and the Client then relies on the browser decoding it.
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';

/** Formats a 16px row can paint directly. */
const RENDERABLE = ['.svg', '.png', '.webp', '.jpg', '.jpeg'];

/** Every format accepted as a source, `.ico` included (the browser may decode it). */
const SOURCE = ['.svg', '.png', '.webp', '.jpg', '.jpeg', '.ico'];

/** Format preference inside one name family (lower wins). */
const FORMAT_RANK = { '.svg': 0, '.png': 1, '.webp': 2, '.jpg': 3, '.jpeg': 3, '.ico': 4 };

/** Skip anything big enough to make a per-row read pointless. */
const MAX_ICON_BYTES = 2 * 1024 * 1024;

/** Directory names that never hold a project's own mark; skip them when scanning. */
const SKIP_DIRS = new Set([
  'node_modules', '.git', '.svn', '.hg', 'dist', 'build', 'out', '.next', '.nuxt',
  '.cache', '.turbo', '.output', 'coverage', 'tmp', '.tmp', 'temp', '.temp',
  'vendor', '.venv', 'venv', 'target', '__pycache__', '.codex-output', '.data',
  'artifacts', 'output', 'docs', 'test', 'tests', '__tests__', 'e2e', '.playwright-cli',
]);

/** Name families that read as "the project's mark". */
const MARK_NAME = /(^|[-_.])(logo|favicon|app[-_]?icon|brand|mark|splash|avatar|icon)([-_.]|$)/i;

/** Well-known locations, most specific first. */
const WELL_KNOWN = [
  // project root
  'favicon.svg', 'favicon.png',
  'logo.svg', 'logo.png',
  'icon.svg', 'icon.png',
  'app-icon.png', 'apple-touch-icon.png',
  // public/ (the usual web-app home)
  'public/favicon.svg', 'public/favicon.png',
  'public/logo.svg', 'public/logo.png',
  'public/icon.svg', 'public/icon.png', 'public/apple-touch-icon.png',
  // src/assets/
  'src/assets/logo.svg', 'src/assets/logo.png',
  'src/assets/icon.svg', 'src/assets/icon.png',
  'src/assets/favicon.svg', 'src/assets/favicon.png',
  // assets/
  'assets/favicon.svg', 'assets/favicon.png',
  'assets/logo.svg', 'assets/logo.png',
  'assets/icon.svg', 'assets/icon.png',
  // static/
  'static/favicon.svg', 'static/favicon.png', 'static/logo.png',
  // Next.js app router convention: app/icon.* is the site icon
  'src/app/icon.svg', 'src/app/icon.png',
  'app/icon.svg', 'app/icon.png',
  // Tauri desktop app icons (the source image, then common exports)
  'src-tauri/icons/icon.png', 'src-tauri/icons/icon.svg',
  'src-tauri/icons/128x128@2x.png', 'src-tauri/icons/128x128.png', 'src-tauri/icons/32x32.png',
];

/** HTML files whose `<link rel="icon">` should be trusted, most specific first. */
const HTML_ENTRIES = ['index.html', 'public/index.html', 'src/index.html', 'app/index.html'];

/** Explicit override files a project can drop in to name its own mark. */
const OVERRIDE = [
  '.dsh/icon.svg', '.dsh/icon.png', '.dsh/icon.webp', '.dsh/icon.jpg', '.dsh/icon.jpeg', '.dsh/icon.ico',
  'dsh.icon.svg', 'dsh.icon.png', 'dsh.icon.webp', 'dsh.icon.jpg', 'dsh.icon.jpeg', 'dsh.icon.ico',
];

/** Whether a file name carries an extension the row can paint. */
const isRenderable = (fileName) => RENDERABLE.includes(path.extname(fileName).toLowerCase());

/** Whether a file name is an accepted icon source (renderable or `.ico`). */
const isSource = (fileName) => SOURCE.includes(path.extname(fileName).toLowerCase());

/**
 * Read one directory without letting a missing or unreadable one throw.
 * @param directory - absolute directory.
 * @returns its entries, or an empty list.
 */
async function readDir(directory) {
  try {
    return await fs.readdir(directory, { withFileTypes: true });
  } catch {
    return [];
  }
}

/**
 * Accept a candidate path if it is a regular, reasonably sized image inside the
 * project.
 * @param projectPath - absolute project root.
 * @param relativePath - candidate from any rule; may be absolute or escape with `..`.
 * @returns the normalized project-relative path, or null when rejected.
 */
async function accept(projectPath, relativePath) {
  if (typeof relativePath !== 'string' || relativePath.trim() === '') return null;
  // Strip a query/hash a browser path may carry (`/icon.png?v=2`).
  const cleaned = relativePath.split(/[?#]/)[0].trim();
  if (cleaned === '') return null;
  const absolute = path.resolve(projectPath, cleaned);
  const relative = path.relative(projectPath, absolute);
  // An icon never lives outside its project: that would let a manifest name any file.
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) return null;
  if (!isSource(relative)) return null;
  try {
    const stat = await fs.stat(absolute);
    if (!stat.isFile() || stat.size === 0 || stat.size > MAX_ICON_BYTES) return null;
  } catch {
    return null;
  }
  return relative.split(path.sep).join('/');
}

/**
 * When a candidate is a renderable image, return it. When it is an `.ico`,
 * look for a renderable sibling (same basename, different extension) so the row
 * paints crisp artwork instead of relying on the browser decoding an ICO;
 * fall back to the `.ico` itself only when nothing better exists.
 * @param projectPath - absolute project root.
 * @param found - a project-relative path already accepted.
 * @returns the path to serve, or null.
 */
async function resolveIco(projectPath, found) {
  if (found === null) return null;
  if (path.extname(found).toLowerCase() !== '.ico') return found;
  const dir = path.dirname(path.join(projectPath, found));
  const base = path.basename(found, path.extname(found));
  for (const ext of ['.svg', '.png', '.webp', '.jpg', '.jpeg']) {
    const sibling = await accept(projectPath, path.relative(projectPath, path.join(dir, base + ext))); // eslint-disable-line no-await-in-loop
    if (sibling !== null) return sibling;
  }
  // Also try a plain `favicon.*` next to the `.ico`.
  for (const ext of ['.svg', '.png']) {
    const sibling = await accept(projectPath, path.relative(projectPath, path.join(dir, 'favicon' + ext))); // eslint-disable-line no-await-in-loop
    if (sibling !== null) return sibling;
  }
  return found;
}

/**
 * Parse `<link rel="icon|shortcut icon|apple-touch-icon|mask-icon" href>` out of
 * an HTML string, largest `sizes` first. Handles both quoting styles.
 * @param html - file text.
 * @returns hrefs in preference order (raw, as written in the HTML).
 */
function iconHrefsFromHtml(html) {
  const hrefs = [];
  const tagRe = /<link\b[^>]*>/gi;
  let tag;
  for (const match of html.matchAll(tagRe)) {
    tag = match[0];
    const rel = /\brel\s*=\s*["']?([^"'>]+)/i.exec(tag)?.[1]?.toLowerCase() ?? '';
    if (!/\b(icon|apple-touch-icon|mask-icon|shortcut)\b/.test(rel)) continue;
    const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]
      ?? /\bhref\s*=\s*([^\s>"']+)/i.exec(tag)?.[1];
    if (typeof href !== 'string' || href.trim() === '') continue;
    if (/^(https?:|data:|\/\/)/i.test(href.trim())) continue; // remote / inline: not a local file
    const sizes = /\bsizes\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1] ?? '';
    const biggest = Math.max(0, ...(sizes.match(/\d+/g) ?? []).map(Number));
    const isApple = rel.includes('apple');
    hrefs.push({ href: href.trim(), biggest, isApple });
  }
  hrefs.sort((a, b) => Number(a.isApple) - Number(b.isApple) || b.biggest - a.biggest);
  return hrefs.map((entry) => entry.href);
}

/**
 * Try to resolve one href relative to an HTML file's directory and the site
 * root (`public/` or the project root itself).
 * @returns the accepted project-relative path, or null.
 */
async function resolveHref(projectPath, htmlDir, href) {
  const bare = href.replace(/^[./]+/, ''); // drop a leading `/` or `./`
  const roots = [htmlDir, path.join(projectPath, 'public'), projectPath];
  for (const root of roots) {
    const candidate = path.relative(projectPath, path.join(root, href.startsWith('/') ? href.slice(1) : href)); // eslint-disable-line no-await-in-loop
    const found = await accept(projectPath, candidate); // eslint-disable-line no-await-in-loop
    if (found !== null) return found;
    // Some projects reference `/icon.png` while the file is at root.
    if (bare !== href) {
      const alt = path.relative(projectPath, path.join(root, bare)); // eslint-disable-line no-await-in-loop
      const foundAlt = await accept(projectPath, alt); // eslint-disable-line no-await-in-loop
      if (foundAlt !== null) return foundAlt;
    }
  }
  return null;
}

/** Icons declared by an HTML entry's `<link rel="icon">` tags. */
async function fromHtml(projectPath) {
  for (const entry of HTML_ENTRIES) {
    let html;
    try {
      html = await fs.readFile(path.join(projectPath, entry), 'utf8'); // eslint-disable-line no-await-in-loop
    } catch {
      continue;
    }
    const htmlDir = path.dirname(path.join(projectPath, entry));
    for (const href of iconHrefsFromHtml(html)) {
      const found = await resolveHref(projectPath, htmlDir, href); // eslint-disable-line no-await-in-loop
      if (found !== null) return resolveIco(projectPath, found); // eslint-disable-line no-await-in-loop
    }
  }
  return null;
}

/** `manifest.json` / web-app manifest icons: largest declared size first. */
async function fromManifest(projectPath) {
  for (const manifestName of ['manifest.json', 'public/manifest.json', 'site.webmanifest', 'public/site.webmanifest', 'manifest.webmanifest', 'public/manifest.webmanifest']) {
    let manifest;
    try {
      manifest = JSON.parse(await fs.readFile(path.join(projectPath, manifestName), 'utf8')); // eslint-disable-line no-await-in-loop
    } catch {
      continue;
    }
    if (manifest === null || typeof manifest !== 'object') continue;

    const icons = manifest.icons;
    if (Array.isArray(icons)) {
      const entries = icons
        .filter((item) => item !== null && typeof item === 'object' && typeof item.src === 'string')
        .map((item) => ({ src: item.src, size: Math.max(0, ...(String(item.sizes ?? '').match(/\d+/g) ?? []).map(Number)) }))
        .sort((a, b) => b.size - a.size);
      for (const entry of entries) {
        const found = await resolveHref(projectPath, path.dirname(path.join(projectPath, manifestName)), entry.src); // eslint-disable-line no-await-in-loop
        if (found !== null) return found;
      }
    }
    if (icons !== null && typeof icons === 'object' && !Array.isArray(icons)) {
      const sizes = Object.keys(icons)
        .map(Number)
        .filter((size) => Number.isFinite(size))
        .sort((a, b) => b - a);
      for (const size of sizes) {
        const found = await resolveHref(projectPath, path.dirname(path.join(projectPath, manifestName)), icons[size]); // eslint-disable-line no-await-in-loop
        if (found !== null) return found;
      }
      for (const value of Object.values(icons)) {
        const found = await resolveHref(projectPath, path.dirname(path.join(projectPath, manifestName)), value); // eslint-disable-line no-await-in-loop
        if (found !== null) return found;
      }
    }

    const actionIcon = manifest.action?.default_icon ?? manifest.browser_action?.default_icon;
    if (typeof actionIcon === 'string') {
      const found = await resolveHref(projectPath, path.dirname(path.join(projectPath, manifestName)), actionIcon); // eslint-disable-line no-await-in-loop
      if (found !== null) return found;
    }
    if (actionIcon !== null && typeof actionIcon === 'object') {
      for (const value of Object.values(actionIcon)) {
        const found = await resolveHref(projectPath, path.dirname(path.join(projectPath, manifestName)), value); // eslint-disable-line no-await-in-loop
        if (found !== null) return found;
      }
    }
  }
  return null;
}

/** An explicit override file the project dropped in to name its mark. */
async function fromOverride(projectPath) {
  for (const candidate of OVERRIDE) {
    const found = await accept(projectPath, candidate); // eslint-disable-line no-await-in-loop
    if (found !== null) return resolveIco(projectPath, found); // eslint-disable-line no-await-in-loop
  }
  return null;
}

/** Well-known fixed paths. */
async function fromWellKnown(projectPath) {
  for (const candidate of WELL_KNOWN) {
    const found = await accept(projectPath, candidate); // eslint-disable-line no-await-in-loop
    if (found !== null) return found;
  }
  return null;
}

/**
 * Bounded recursive scan for a mark-named image **that belongs to the project
 * itself**, not to one component, plugin, or dependency living inside it.
 *
 * Policy: only a mark at the project's own level counts — the root, or a
 * conventional asset directory (`public/`, `assets/`, `src/assets/`, `static/`,
 * and their shallow subdirectories such as a brand folder). A mark-shaped
 * `icon.svg` inside a code subdirectory (e.g. `plugins/foo/icon.svg` or
 * `src/components/Button/icon.svg`) is a component's glyph, not the project's
 * identity, so it is ignored — a project with no mark of its own falls back to
 * its letter tile rather than wearing a random component's icon.
 */
async function fromScan(projectPath) {
  /** Asset roots whose contents may hold the project's real mark. */
  const ASSET_ROOTS = ['public', 'assets', 'src/assets', 'static', 'src/static', 'resources', 'images', 'img'];
  /** How deep under an asset root a mark may sit (e.g. `public/assets/brand/`). */
  const MAX_ASSET_DEPTH = 3;

  const hits = [];
  const consider = (entry, relative, depth) => {
    if (!entry.isFile() || !isSource(entry.name)) return;
    if (!MARK_NAME.test(entry.name.replace(/\.[^.]+$/, ''))) return;
    const lower = relative.toLowerCase();
    // A component icon library (many `*Icon.svg`) never holds the project mark.
    if (/(^|\/)(icons?|icon-library|svg-icons|components?)\//.test(lower)
      && !/(logo|favicon|brand|app-icon|mark)/.test(lower)) return;
    const name = entry.name.toLowerCase();
    const family = /logo/.test(name) ? 0
      : /brand|app[-_]?icon|splash/.test(name) ? 1
        : /favicon/.test(name) ? 2
          : /icon/.test(name) ? 3
            : 4;
    hits.push({
      relative,
      depth,
      family,
      rank: FORMAT_RANK[path.extname(name).toLowerCase()] ?? 9,
      size: Math.max(0, ...(name.match(/\d{2,4}/g) ?? []).map(Number)),
      isIco: path.extname(name).toLowerCase() === '.ico',
    });
  };

  // 1. The project root only — a mark dropped straight in.
  for (const entry of await readDir(projectPath)) consider(entry, entry.name, 1);

  // 2. Conventional asset directories, shallow.
  const walkAsset = async (directory, relativeDir, depth) => {
    if (depth > MAX_ASSET_DEPTH) return;
    for (const entry of await readDir(directory)) { // eslint-disable-line no-await-in-loop
      const relative = `${relativeDir}/${entry.name}`;
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name.toLowerCase())) continue;
        await walkAsset(path.join(directory, entry.name), relative, depth + 1); // eslint-disable-line no-await-in-loop
        continue;
      }
      consider(entry, relative, depth);
    }
  };
  for (const assetRoot of ASSET_ROOTS) {
    const abs = path.join(projectPath, assetRoot);
    let isDir = false;
    try { isDir = (await fs.stat(abs)).isDirectory(); } catch { isDir = false; } // eslint-disable-line no-await-in-loop
    if (isDir) await walkAsset(abs, assetRoot, 2); // eslint-disable-line no-await-in-loop
  }

  hits.sort((a, b) => (
    a.depth - b.depth
    || a.family - b.family
    || a.rank - b.rank
    || (a.isIco ? 1 : 0) - (b.isIco ? 1 : 0)
    || b.size - a.size
    || a.relative.localeCompare(b.relative)
  ));
  if (hits.length === 0) return null;
  return resolveIco(projectPath, hits[0].relative);
}

/** Loose logo/icon/favicon images in the project root (last resort). */
async function fromRoot(projectPath) {
  let best = null;
  for (const entry of await readDir(projectPath)) {
    if (!entry.isFile() || !isSource(entry.name)) continue;
    const name = entry.name.toLowerCase();
    if (!/logo|icon|favicon|brand|mark/.test(name)) continue;
    const rank = [
      /logo/.test(name) ? 0 : /brand|mark/.test(name) ? 1 : /favicon/.test(name) ? 2 : 3,
      FORMAT_RANK[path.extname(name).toLowerCase()] ?? 9,
    ];
    if (best === null || rank[0] < best.rank[0] || (rank[0] === best.rank[0] && rank[1] < best.rank[1])) {
      best = { name: entry.name, rank };
    }
  }
  return best === null ? null : resolveIco(projectPath, best.name);
}

/**
 * Find the icon a project should be shown with.
 * @param projectPath - absolute project directory.
 * @returns the icon's project-relative path, or null when the project has none.
 */
export async function findProjectIcon(projectPath) {
  if (typeof projectPath !== 'string' || projectPath === '') return null;
  let stat;
  try {
    stat = await fs.stat(projectPath);
  } catch {
    return null;
  }
  if (!stat.isDirectory()) return null;

  const steps = [
    () => fromOverride(projectPath),
    () => fromHtml(projectPath),
    () => fromManifest(projectPath),
    () => fromWellKnown(projectPath),
    () => fromScan(projectPath),
    () => fromRoot(projectPath),
  ];

  for (const step of steps) {
    const found = await step(); // eslint-disable-line no-await-in-loop
    if (found !== null) return found;
  }
  return null;
}
