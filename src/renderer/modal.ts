/** Native dialogs make the page inert but their keyboard events still bubble to window. */
export function hasOpenModal(): boolean {
  return document.querySelector('dialog[open], [aria-modal="true"]:not(dialog)') !== null
}
