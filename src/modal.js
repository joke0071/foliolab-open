const options = new WeakMap();
let active = null;
let clickOpener = null;

const focusable = 'a[href], button, input, select, textarea, summary, iframe, [tabindex], [contenteditable=true]';
const visible = element => element?.isConnected && !element.matches(':disabled') && element.getClientRects().length > 0;
const focus = element => element.focus({preventScroll:true});
const title = dialog => document.getElementById(dialog.getAttribute('aria-labelledby'));

function finish(session) {
 if(active !== session) return;
 active = null;
 document.documentElement.classList.remove('dialog-open');
 if(!session.restoreFocus) return;
 const target = visible(session.opener) ? session.opener : options.get(session.dialog).focusFallback?.(session.opener);
 if(!visible(target)) return;
 const {top,bottom}=target.getBoundingClientRect();
 if(top<0||bottom>(document.getElementById('mobileNav')?.getBoundingClientRect().top||innerHeight))target.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
 focus(target);
}

export function trackModalOpeners() {
 document.addEventListener('click', event => {
  const opener = event.target.closest('button, a[href], summary');
  if(!opener) return;
  clickOpener = opener;
  setTimeout(() => {if(clickOpener === opener) clickOpener = null;}, 0);
 }, {capture:true});
 new MutationObserver(()=>{if(active&&!active.dialog.isConnected)finish(active);})
  .observe(document.body,{childList:true,subtree:true});
}

export function modalOpener() {
 return clickOpener ?? document.activeElement;
}

export function configureModal(dialog, handlers = {}) {
 if(options.has(dialog)) return;
 options.set(dialog, handlers);
 let backdropPress = false;
 const outside = event => {
  if(event.target !== dialog) return false;
  const {left, top, right, bottom} = dialog.getBoundingClientRect();
  return event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom;
 };
 let drag = null;
 dialog.addEventListener('pointerdown', event => {
  backdropPress = outside(event);
  drag = null;
  if(!event.isPrimary || event.button !== 0 || !matchMedia('(max-width:720px)').matches ||
     !dialog.matches('.app-dialog:not([closedby=none],.history-calendar-panel)') ||
     !event.target.closest('.dialog-head') || event.target.closest(focusable)) return;
  drag = {id:event.pointerId, x:event.clientX, y:event.clientY};
  dialog.setPointerCapture(event.pointerId);
 });
 dialog.addEventListener('pointercancel', () => {drag = null;});
 dialog.addEventListener('pointerup', event => {
  if(drag?.id !== event.pointerId) return;
  const dy = event.clientY - drag.y, dx = event.clientX - drag.x;
  drag = null;
  if(dy >= 56 && dy > 1.5 * Math.abs(dx)) closeModal(dialog);
 });
 dialog.addEventListener('click', event => {
  if(event.target.closest('[data-dialog-close]') || (backdropPress && outside(event))) closeModal(dialog);
  backdropPress = false;
 });
 dialog.addEventListener('cancel', event => {
  if(event.target !== dialog) return;
  event.preventDefault();
  closeModal(dialog);
 });
 dialog.addEventListener('close', () => {
  if(dialog.open) return;
  if(active?.dialog === dialog) finish(active);
  handlers.onClose?.();
 });
 dialog.addEventListener('keydown', event => {
  if(event.key !== 'Tab' || event.defaultPrevented) return;
  const nodes = [...dialog.querySelectorAll(focusable)].filter(node => node.tabIndex >= 0 && visible(node));
  const first = nodes[0], last = nodes.at(-1), current = document.activeElement;
  const edge = event.shiftKey ? first : last;
  const direction = event.shiftKey ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
  if(!edge || !dialog.contains(current) || !(current.compareDocumentPosition(edge) & direction)) {
   event.preventDefault();
   const target = (event.shiftKey ? last : first) ?? title(dialog);
   if(target) target.focus();
  }
 });
}

export function canOpenModal(dialog) {
 return !active?.dialog.isConnected || !active.dialog.open || active.dialog === dialog;
}

export function openModal(dialog, opener = modalOpener()) {
 if(!canOpenModal(dialog)) return false;
 if(!options.has(dialog)) configureModal(dialog);
 if(!dialog.open) {
  dialog.showModal();
  active = {dialog, opener, restoreFocus:true};
  document.documentElement.classList.add('dialog-open');
 }
 const target = options.get(dialog).initialFocus?.() ?? title(dialog);
 if(target) focus(target);
 return true;
}

export function closeModal(dialog, {force = false, restoreFocus = true} = {}) {
 if(!dialog.open || (!force && options.get(dialog)?.beforeClose?.() === false)) return false;
 const session = active?.dialog === dialog ? active : null;
 if(session) session.restoreFocus = restoreFocus;
 dialog.close();
 if(session) finish(session);
 return true;
}
