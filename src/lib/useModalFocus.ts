import { useEffect, useRef, type RefObject } from 'react';

type FocusTarget =
  | HTMLElement
  | null
  | undefined
  | RefObject<HTMLElement | null>
  | (() => HTMLElement | null | undefined);

export interface UseModalFocusOptions {
  /** Called on Escape. Guard inside it if the dialog must stay open (e.g. while submitting). */
  onClose: () => void;
  /**
   * Fallback for where focus goes on close, used when the element that opened the dialog
   * has left the page, is hidden or is inert. By default focus returns to the opener.
   */
  restoreFocusTo?: FocusTarget;
  /** Element to focus when the dialog opens. Defaults to the first tabbable element. */
  initialFocus?: FocusTarget;
  /**
   * Make every other top-level body child inert while open (true for modal dialogs).
   * A non-modal side panel can pass false and still trap Tab inside itself.
   */
  inertOthers?: boolean;
}

const TABBABLE = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'iframe',
  'audio[controls]',
  'video[controls]',
  'summary',
  '[contenteditable]:not([contenteditable="false"])',
  '[tabindex]',
].join(',');

/** Open dialogs, newest last. Only the top one handles Tab and Escape. */
const modalStack: symbol[] = [];

function resolveTarget(target: FocusTarget): HTMLElement | null {
  if (!target) return null;
  if (typeof target === 'function') return target() ?? null;
  if (target instanceof HTMLElement) return target;
  return target.current ?? null;
}

function isFocusable(el: HTMLElement | null): el is HTMLElement {
  if (!el || !el.isConnected) return false;
  if (el.closest('[inert]')) return false;
  if ((el as HTMLButtonElement).disabled) return false;
  // Hidden by display:none (or inside a hidden ancestor) has no client rects.
  if (el.getClientRects().length === 0) return false;
  return getComputedStyle(el).visibility !== 'hidden';
}

function getTabbables(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(TABBABLE)).filter(
    (el) => el.tabIndex >= 0 && isFocusable(el),
  );
}

/** The direct child of <body> that holds the dialog (its portal root). */
function getPortalRoot(container: HTMLElement): HTMLElement {
  let node: HTMLElement = container;
  while (node.parentElement && node.parentElement !== document.body) {
    node = node.parentElement;
  }
  return node;
}

/**
 * Focus management for a dialog: moves focus in on open, traps Tab / Shift+Tab inside,
 * closes on Escape, makes the rest of the page inert (optional) and returns focus to the
 * element that opened it.
 */
export function useModalFocus(
  open: boolean,
  containerRef: RefObject<HTMLElement | null>,
  options: UseModalFocusOptions,
): void {
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const releaseInertRef = useRef<(() => void) | null>(null);
  const inertOthers = options.inertOthers ?? true;

  useEffect(() => {
    if (!open) return;
    const container = containerRef.current;
    if (!container) return;

    const id = Symbol('modal');
    modalStack.push(id);

    const active = document.activeElement;
    const opener =
      active instanceof HTMLElement && active !== document.body && !container.contains(active)
        ? active
        : null;

    // Move focus in.
    const initial = resolveTarget(optionsRef.current.initialFocus);
    if (!container.contains(document.activeElement)) {
      const target = initial ?? getTabbables(container)[0] ?? container;
      if (target === container && !container.hasAttribute('tabindex')) {
        container.setAttribute('tabindex', '-1');
      }
      target.focus({ preventScroll: true });
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (modalStack[modalStack.length - 1] !== id) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        optionsRef.current.onClose();
        return;
      }

      if (e.key !== 'Tab') return;
      const tabbables = getTabbables(container);
      e.preventDefault();
      if (tabbables.length === 0) {
        container.focus({ preventScroll: true });
        return;
      }

      const current = document.activeElement as HTMLElement | null;
      const index = current ? tabbables.indexOf(current) : -1;
      let next: HTMLElement;
      if (index >= 0) {
        const step = e.shiftKey ? -1 : 1;
        next = tabbables[(index + step + tabbables.length) % tabbables.length];
      } else if (current && container.contains(current)) {
        // Focus sits on a non-tabbable element inside (the heading): go to its DOM neighbour.
        if (e.shiftKey) {
          const before = tabbables.filter(
            (el) => current.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING,
          );
          next = before[before.length - 1] ?? tabbables[tabbables.length - 1];
        } else {
          next =
            tabbables.find(
              (el) => current.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING,
            ) ?? tabbables[0];
        }
      } else {
        // Focus escaped (a click on the page behind a side panel): bring it back.
        next = e.shiftKey ? tabbables[tabbables.length - 1] : tabbables[0];
      }
      next.focus();
    };

    document.addEventListener('keydown', onKeyDown, true);

    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      const at = modalStack.indexOf(id);
      if (at >= 0) modalStack.splice(at, 1);

      // Siblings must be focusable again before focus can go back to the opener.
      releaseInertRef.current?.();

      const fallback = resolveTarget(optionsRef.current.restoreFocusTo);
      const target = isFocusable(opener) ? opener : isFocusable(fallback) ? fallback : null;
      // Only move focus if it is not already somewhere meaningful outside the dialog.
      const now = document.activeElement;
      const focusLost = !now || now === document.body || container.contains(now) || !now.isConnected;
      if (target && focusLost) target.focus({ preventScroll: true });
    };
  }, [open, containerRef]);

  // Inert siblings (declared after the focus effect so the opener is read before it
  // becomes inert). Separate from the focus effect so a breakpoint change (side panel
  // becoming a modal sheet) can toggle it without re-running focus capture and restore.
  useEffect(() => {
    if (!open || !inertOthers) return;
    const container = containerRef.current;
    if (!container) return;

    const portalRoot = getPortalRoot(container);
    const madeInert: HTMLElement[] = [];
    for (const child of Array.from(document.body.children)) {
      if (!(child instanceof HTMLElement)) continue;
      if (child === portalRoot) continue;
      if (child.tagName === 'SCRIPT' || child.tagName === 'STYLE' || child.tagName === 'LINK') continue;
      if (child.inert) continue; // someone else owns it; leave it alone
      child.inert = true;
      madeInert.push(child);
    }

    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      for (const el of madeInert) el.inert = false;
    };
    releaseInertRef.current = release;
    return () => {
      release();
      if (releaseInertRef.current === release) releaseInertRef.current = null;
    };
  }, [open, inertOthers, containerRef]);
}
