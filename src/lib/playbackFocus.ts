// A synchronous lease also cancels starts still awaiting browser audio unlock.
let active: { stop: () => void; token: symbol } | undefined;
export function stopPlayback() {
  const previous = active; active = undefined; previous?.stop();
}
export function claimPlayback(stop: () => void) {
  const previous = active;
  const token = Symbol('playback');
  active = { stop, token };
  previous?.stop();
  return () => active?.token === token;
}

let previewShortcut: (() => void) | undefined;
export function setPreviewShortcut(handler?: () => void) { previewShortcut = handler; }
export function handlePreviewShortcut() {
  if (!previewShortcut) return false;
  previewShortcut(); return true;
}
