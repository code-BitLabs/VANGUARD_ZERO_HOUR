/**
 * Touch target classification for the mobile control surfaces.
 *
 * A touch that lands on a real control (button, link, field, explicit touch-interactive marker)
 * must never be reinterpreted as a movement or look gesture, and the passive touch fallback must
 * not preventDefault it.
 */
const INTERACTIVE_SELECTOR =
  'button, a, input, select, textarea, [role="button"], [data-touch-interactive]';

export function isInteractiveTouchTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(INTERACTIVE_SELECTOR) !== null;
}
