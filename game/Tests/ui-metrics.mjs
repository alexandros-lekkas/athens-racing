// Cleanliness counts for a screen, measured from the DOM (owner: "the UI to be cleaner").
// Every interface climb reports these each round and drives them down:
//   elements        visible leaf-ish elements that draw something (text, icon, control, filled box)
//   fontSizes       distinct computed font sizes among visible text
//   spacings        distinct non-zero padding/gap values (px, rounded) on visible boxes
//   borders         distinct visible border/outline styles (width style colour) and inset box-shadow rims
//   controlHeights  distinct heights of focusable controls (buttons, items, inputs)
//   leftEdges       distinct left edges among text-bearing blocks (fewer = one grid)
//   aligned         share of controls whose left or right edge matches another control within 1 px
// Usage in a capture script (Playwright):
//   import {measure} from './ui-metrics.mjs';
//   const m = await measure(page, '#trial-settings');  // any selector; default '#trial'
//   writeFileSync('metrics.json', JSON.stringify(m, null, 1));
export async function measure(page, rootSelector = '#trial') {
  return page.evaluate(root => {
    const scope = document.querySelector(root) || document.body;
    const vis = el => {
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1 || r.bottom < 0 || r.right < 0 || r.top > innerHeight || r.left > innerWidth) return false;
      const s = getComputedStyle(el);
      return s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > .02;
    };
    const all = [...scope.querySelectorAll('*')].filter(vis);
    const px = v => Math.round(parseFloat(v) || 0);
    const draws = el => {
      const s = getComputedStyle(el);
      const text = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
      const box = (s.backgroundColor !== 'rgba(0, 0, 0, 0)' && s.backgroundColor !== 'transparent') || s.backgroundImage !== 'none'
        || parseFloat(s.borderTopWidth) > 0 || parseFloat(s.borderLeftWidth) > 0 || s.boxShadow !== 'none';
      return text || box || el.tagName === 'svg' || el.matches('input,img,canvas');
    };
    const drawn = all.filter(el => draws(el) && !el.closest('svg :not(svg)') || el.tagName === 'svg');
    const textEls = all.filter(el => [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()));
    const fontSizes = new Set(textEls.map(el => px(getComputedStyle(el).fontSize)));
    const spacings = new Set();
    for (const el of all) {
      const s = getComputedStyle(el);
      for (const k of ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'rowGap', 'columnGap']) { const v = px(s[k]); if (v > 0) spacings.add(v); }
    }
    const borders = new Set();
    for (const el of all) {
      const s = getComputedStyle(el);
      for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
        const w = parseFloat(s['border' + side + 'Width']);
        if (w > 0 && s['border' + side + 'Style'] !== 'none') borders.add(`${w}px ${s['border' + side + 'Style']} ${s['border' + side + 'Color']}`);
      }
      if (s.boxShadow && s.boxShadow !== 'none' && /inset/.test(s.boxShadow)) borders.add('rim ' + s.boxShadow.replace(/\s+/g, ' ').slice(0, 60));
    }
    const controls = all.filter(el => el.matches('button,.item,input,select,[role=button],[role=tab],.ctl,.seg i,.act'));
    const heights = new Set(controls.map(el => Math.round(el.getBoundingClientRect().height)));
    const blocks = textEls.map(el => Math.round(el.getBoundingClientRect().left));
    const leftEdges = new Set(blocks);
    const rects = controls.map(el => el.getBoundingClientRect());
    const aligned = rects.filter((r, i) => rects.some((o, j) => j !== i && (Math.abs(o.left - r.left) <= 1 || Math.abs(o.right - r.right) <= 1))).length;
    return {
      root,
      elements: drawn.length,
      fontSizes: fontSizes.size, fontSizeList: [...fontSizes].sort((a, b) => a - b),
      spacings: spacings.size, spacingList: [...spacings].sort((a, b) => a - b),
      borders: borders.size,
      controlHeights: heights.size, controlHeightList: [...heights].sort((a, b) => a - b),
      leftEdges: leftEdges.size,
      aligned: controls.length ? +(aligned / controls.length).toFixed(2) : 1,
      controls: controls.length,
    };
  }, rootSelector);
}
