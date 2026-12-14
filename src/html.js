// Tiny HTML helpers. Regex based on purpose: no dependencies, and we only need
// tags and attributes, not a full DOM.

/** Remove comments, and the content of <script> and <style> blocks when asked. */
export function stripComments(html) {
  return html.replace(/<!--[\s\S]*?-->/g, '');
}

export function stripScriptBodies(html) {
  return html.replace(/(<script\b[^>]*>)[\s\S]*?(<\/script>)/gi, '$1$2');
}

/** Parse the attributes of one tag's inner text: `a href="x" class=y` */
export function parseAttrs(text) {
  const attrs = {};
  const re = /([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = re.exec(text))) {
    const name = m[1].toLowerCase();
    if (!(name in attrs)) attrs[name] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return attrs;
}

/** All tags with this name, as attribute objects. */
export function findTags(html, tagName) {
  const re = new RegExp(`<${tagName}\\b([^>]*)>`, 'gi');
  const out = [];
  let m;
  while ((m = re.exec(html))) out.push(parseAttrs(m[1]));
  return out;
}

export function getTitle(html) {
  const m = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return m ? decodeEntities(m[1]).replace(/\s+/g, ' ').trim() : null;
}

/** <meta name="x" content="..."> (name or property). Returns all matching contents. */
export function getMeta(html, name) {
  const want = name.toLowerCase();
  return findTags(html, 'meta')
    .filter((a) => (a.name || a.property || '').toLowerCase() === want)
    .map((a) => a.content || '');
}

/** <link rel="..."> tags whose rel list contains `rel`. */
export function getLinks(html, rel) {
  return findTags(html, 'link').filter((a) =>
    (a.rel || '').toLowerCase().split(/\s+/).includes(rel.toLowerCase()),
  );
}

/**
 * URLs of things the page loads (images, scripts, styles, iframes, media).
 * Used for the mixed content check.
 */
export function resourceUrls(html) {
  const out = [];
  const add = (u) => u && out.push(u.trim());
  for (const a of findTags(html, 'img')) {
    add(a.src);
    srcsetUrls(a.srcset).forEach(add);
  }
  for (const a of findTags(html, 'source')) {
    add(a.src);
    srcsetUrls(a.srcset).forEach(add);
  }
  for (const tag of ['script', 'iframe', 'video', 'audio', 'embed']) {
    for (const a of findTags(html, tag)) add(a.src);
  }
  for (const a of findTags(html, 'link')) {
    const rel = (a.rel || '').toLowerCase();
    if (/stylesheet|icon|preload|modulepreload|manifest/.test(rel)) add(a.href);
  }
  // url(...) inside <style> blocks and style="" attributes.
  const cssUrl = /url\(\s*['"]?(http:\/\/[^'")\s]+)/gi;
  let m;
  while ((m = cssUrl.exec(html))) add(m[1]);
  return out;
}

/** <a href> values. */
export function anchorHrefs(html) {
  return findTags(html, 'a')
    .map((a) => a.href)
    .filter(Boolean);
}

/** Every absolute http(s) URL anywhere in the text, including inline JSON. */
export function allAbsoluteUrls(text) {
  const unescaped = text.replace(/\\\//g, '/');
  return unescaped.match(/https?:\/\/[^\s"'<>()\\,]+/gi) || [];
}

function srcsetUrls(srcset) {
  if (!srcset) return [];
  return srcset
    .split(',')
    .map((part) => part.trim().split(/\s+/)[0])
    .filter(Boolean);
}

export function decodeEntities(s) {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}
