// Drawings made for the simulation's pages: the three ways to improve a line, the four goals of a search and
// the big Analyst. Each is plain SVG whose colours come from the card it stands in (--art, improve.css).
//
//   wayArt(id)      'change' | 'analyst' | 'optimizer'
//   goalArt(id)     'throughput' | 'profit' | 'leadTime' | 'energy'
//   analystBot(mood)  the Analyst itself; mood: 'idle' | 'busy' | 'wait' | 'happy' | 'sad'
//   followPointer(el) its eyes look at the pointer while that is over `el`
const SVG = 'http://www.w3.org/2000/svg';

export function drawing(viewBox, markup, className = '') {
  const node = document.createElementNS(SVG, 'svg');
  node.setAttribute('viewBox', viewBox);
  node.setAttribute('aria-hidden', 'true');
  node.setAttribute('class', `art ${className}`.trim());
  node.innerHTML = markup;
  return node;
}

const slider = (y, x) => `<path class="a-dim" d="M6 ${y}H42"/><path class="a-line" d="M6 ${y}H${x - 4}"/><circle class="a-line" cx="${x}" cy="${y}" r="3.5"/>`;

const WAYS = {
  // Three sliders, as in the bench it opens.
  change: ['0 0 48 48', slider(13, 31) + slider(24, 17) + slider(35, 36)],
  // Many tries, one of them in the sight.
  optimizer: ['0 0 120 96', `
    <path class="a-dim" d="M12 84V12M12 84H110"/>
    ${[[24, 70], [34, 58], [30, 44], [46, 66], [52, 50], [46, 34], [64, 58], [70, 72], [92, 60], [98, 76], [62, 40]].map(([x, y]) => `<circle class="a-dot" cx="${x}" cy="${y}" r="3"/>`).join('')}
    <g class="a-sight"><circle class="a-line" cx="86" cy="28" r="14"/><path class="a-line" d="M86 7v9M86 40v9M65 28h9M98 28h9"/><circle class="a-solid" cx="86" cy="28" r="5"/></g>`],
};

// The four goals.
const box = (x, y, cls = 'a-solid') => `<g class="${cls}"><rect x="${x}" y="${y}" width="18" height="16" rx="3"/></g>`;
const coin = (x, y) => `<path class="a-coin" d="M${x - 14} ${y}v6c0 3.4 6.3 6 14 6s14-2.6 14-6v-6"/><ellipse class="a-coin is-top" cx="${x}" cy="${y}" rx="14" ry="6"/>`;
const GOALS = {
  throughput: ['0 0 140 96', `
    <path class="a-dim" d="M8 78H132"/><circle class="a-dimfill" cx="20" cy="85" r="4"/><circle class="a-dimfill" cx="53" cy="85" r="4"/><circle class="a-dimfill" cx="87" cy="85" r="4"/><circle class="a-dimfill" cx="120" cy="85" r="4"/>
    <g class="a-run">${box(14, 60)}${box(44, 60)}${box(74, 60)}${box(104, 60)}${box(74, 42)}${box(104, 42)}${box(104, 24)}</g>
    <path class="a-line" d="M16 44 60 14M44 13h17v16"/>`],
  profit: ['0 0 140 96', `<g class="a-pile">${[78, 68, 58].map((y) => coin(36, y)).join('')}${[78, 68, 58, 48, 38].map((y) => coin(70, y)).join('')}${[78, 68, 58, 48, 38, 28, 18].map((y) => coin(104, y)).join('')}</g>`],
  leadTime: ['0 0 140 96', `
    <circle class="a-dim" cx="76" cy="52" r="32"/><path class="a-line" d="M76 20a32 32 0 0 1 30 21"/><path class="a-line" d="M68 8h16M76 8v11M100 24l6-6"/>
    <g class="a-hand"><path class="a-line" d="M76 52 94 37"/></g><circle class="a-solid" cx="76" cy="52" r="5"/>
    <path class="a-line" d="M10 40h22M4 54h26M14 68h20"/>`],
  energy: ['0 0 140 96', `
    <path class="a-dim" d="M26 82a48 48 0 1 1 88 0"/><path class="a-line" d="M26 82a48 48 0 0 1 14-54"/>
    <path class="a-solid a-bolt" d="M76 22 54 58h15l-6 26 25-38H72z"/>`],
};

export const wayArt = (id) => (id === 'analyst' ? analystBot('idle', 'is-door') : drawing(...WAYS[id], id === 'optimizer' ? 'is-bold' : ''));
export const goalArt = (id) => drawing(...GOALS[id], 'is-bold');

/** The Analyst: the app's own bot (editor-hud.js botMark) inside a gauge. The gauge's arc says how it is doing. */
export function analystBot(mood = 'idle', className = '') {
  return drawing('0 0 200 200', `
    <circle class="b-ticks" cx="100" cy="100" r="94" pathLength="360"/>
    <circle class="b-ring" cx="100" cy="100" r="82"/><circle class="b-arc" cx="100" cy="100" r="82" pathLength="360"/>
    <g transform="translate(47.200 53) scale(4.400)">
      <path class="b-line" d="M12 5.600V3.800M1.800 11.200v3.200M22.200 11.200v3.200"/><circle class="b-lamp" cx="12" cy="2.800" r="1"/>
      <rect class="b-head" x="3.600" y="5.600" width="16.800" height="13.600" rx="4.200"/>
      <rect class="b-visor" x="6.600" y="9.200" width="10.800" height="6.200" rx="2.600"/>
      <g class="b-eyes"><rect x="9" y="11.200" width="1.500" height="2.200" rx=".75"/><rect x="13.500" y="11.200" width="1.500" height="2.200" rx=".75"/></g>
    </g>`, `bot is-${mood} ${className}`.trim());
}

/** Its eyes follow the pointer a little, while that is over `el`. */
export function followPointer(el) {
  const bot = el.querySelector('.bot');
  if (!bot || matchMedia('(prefers-reduced-motion: reduce)').matches) return el;
  const look = (x, y) => { bot.style.setProperty('--look-x', `${x.toFixed(2)}px`); bot.style.setProperty('--look-y', `${y.toFixed(2)}px`); };
  el.addEventListener('pointermove', (event) => {
    const at = bot.getBoundingClientRect();
    const [dx, dy] = [event.clientX - (at.left + at.width / 2), event.clientY - (at.top + at.height / 2)];
    const far = Math.hypot(dx, dy) || 1;
    const reach = Math.min(1, far / 200);
    look((dx / far) * reach * 1.4, (dy / far) * reach * 0.8);
  });
  el.addEventListener('pointerleave', () => look(0, 0));
  return el;
}
