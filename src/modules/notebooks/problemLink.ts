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

// Keep detection in sync with the one-time notebook_problem_tags SQL backfill.
export function inferLeetcodeNumber(...texts: string[]): number | null {
  const numbers = new Set<number>();
  for (const text of texts) {
    const prefix = text.match(/^\s*(\d+)[.．、](?!\d)/);
    if (prefix) numbers.add(Number(prefix[1]));
    for (const match of text.matchAll(/(?:力扣|leetcode)\s*[#：:]?\s*(\d+)(?![\da-z]|[.．]\d)/gi)) {
      numbers.add(Number(match[1]));
    }
  }
  const [candidate] = numbers;
  return numbers.size === 1 && candidate && isLeetcodeNumber(candidate) ? candidate : null;
}

export function isLeetcodeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 2147483647;
}

export function parseLeetcodeNumber(value: string) {
  const text = value.trim();
  if (!text) return null;
  if (!/^\d+$/.test(text) || !isLeetcodeNumber(Number(text)))
    throw new Error('力扣序号须为 1 至 2147483647 的整数');
  return Number(text);
}
