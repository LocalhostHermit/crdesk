// Copies text. navigator.clipboard only exists on HTTPS and localhost, so elsewhere (like a plain
// HTTP preview) a hidden text box is selected and copied the old way. Returns whether it worked.
export async function copyText(text: string): Promise<boolean> {
  if (window.isSecureContext && navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {}
  }
  const box = document.createElement('textarea');
  box.value = text;
  box.setAttribute('readonly', '');
  box.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
  document.body.append(box);
  box.select();
  box.setSelectionRange(0, text.length);
  let ok = false;
  try { ok = document.execCommand('copy'); } catch {}
  box.remove();
  return ok;
}

/** Selects an element's text, so it can be copied by hand when copying failed. */
export function selectText(el: Element | null) {
  if (el) getSelection()?.selectAllChildren(el);
}
