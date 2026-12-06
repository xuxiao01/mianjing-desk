const leetCodeHosts = new Set([
  'leetcode.cn',
  'www.leetcode.cn',
  'leetcode.com',
  'www.leetcode.com',
]);

export function parseLeetCodeProblemUrl(value: string) {
  const link = value.trim();
  if (!/^https:\/\//i.test(link)) return null;
  try {
    const url = new URL(link);
    if (
      leetCodeHosts.has(url.hostname) &&
      !url.port &&
      !url.username &&
      !url.password &&
      /^\/problems\/[a-z\d-]+(?:\/|$)/i.test(url.pathname)
    )
      return url.href;
  } catch {
    return null;
  }
  return null;
}

function problemLink(text: string, href: string) {
  const url = parseLeetCodeProblemUrl(href);
  return url ? { text: text.replace(/\s+/g, ' ').trim() || url, url } : null;
}

export function readPastedProblemLink(clipboard: DataTransfer) {
  const html = clipboard.getData('text/html');
  if (html) {
    // Keep clipboard markup inert and extract only the link's text and address.
    const template = document.createElement('template');
    template.innerHTML = html;
    const links = template.content.querySelectorAll('a[href]');
    if (links.length > 1) return null;
    const link = links[0];
    if (link) {
      const parsed = problemLink(link.textContent ?? '', link.getAttribute('href') ?? '');
      if (parsed) return parsed;
    }
  }

  const plain = clipboard.getData('text/plain').trim();
  const markdown = /^\[(.+)\]\((\S+)\)$/.exec(plain);
  return markdown ? problemLink(markdown[1]!, markdown[2]!) : problemLink('', plain);
}
