export const productName = 'X²';

export function pageTitle(title?: string) {
  return title ? `${title} · ${productName}` : productName;
}
