type Child = Node | string | null | undefined | false;
type Attrs = Record<string, string | number | boolean | null | undefined>;

/** Creates an element. Strings always become text nodes, so outside data can never turn into HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K, attrs: Attrs = {}, ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  setAttrs(el, attrs);
  el.append(...children.filter((c): c is Node | string => typeof c === 'string' || c instanceof Node));
  return el;
}

export function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Attrs = {}): SVGElementTagNameMap[K] {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  setAttrs(el, attrs);
  return el;
}

/** false, null and undefined remove the attribute; true sets it empty. */
export function setAttrs(el: Element, attrs: Attrs): void {
  for (const [name, value] of Object.entries(attrs)) {
    if (value === false || value === null || value === undefined) el.removeAttribute(name);
    else el.setAttribute(name, value === true ? '' : String(value));
  }
}

/**
 * Makes `parent` hold one element per item, reusing elements by position.
 * Reuse matters: replacing a focused button would drop the keyboard focus.
 */
export function syncRows<T, E extends HTMLElement>(
  parent: HTMLElement, items: readonly T[], create: (index: number) => E, update: (el: E, item: T, index: number) => void,
): void {
  while (parent.children.length > items.length) parent.lastElementChild?.remove();
  items.forEach((item, i) => {
    let el = parent.children[i] as E | undefined;
    if (!el) {
      el = create(i);
      parent.append(el);
    }
    update(el, item, i);
  });
}
