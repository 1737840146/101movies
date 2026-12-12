let pendingBrowseFocusHref: string | null = null;

export function setPendingBrowseFocus(href: string | null): void {
  pendingBrowseFocusHref = href && href.trim() ? href.trim() : null;
}

export function hasPendingBrowseFocus(): boolean {
  return Boolean(pendingBrowseFocusHref);
}

export function tryRestoreBrowseFocus(container: HTMLElement): boolean {
  if (!pendingBrowseFocusHref) return false;
  const targetHref = pendingBrowseFocusHref;
  try {
    const escaped =
      typeof CSS !== "undefined" && typeof CSS.escape === "function"
        ? CSS.escape(targetHref)
        : targetHref.replace(/["\\]/g, "\\$&");
    const card = container.querySelector<HTMLAnchorElement>(
      `a.media-card[href="${escaped}"]`
    );
    if (!card) return false;
    pendingBrowseFocusHref = null;
    card.focus({ preventScroll: true });
    return true;
  } catch {
    return false;
  }
}
