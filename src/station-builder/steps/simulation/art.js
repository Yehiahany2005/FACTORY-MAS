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

const slider = (y, x, k) => `<path class="a-dim" d="M12 ${y}H108"/><path class="a-line" d="M12 ${y}H${x}"/><g class="a-knob" style="--k:${k}"><circle class="a-solid" cx="${x}" cy="${y}" r="8.5"/><circle class="a-hole" cx="${x}" cy="${y}" r="3"/></g>`;

const WAYS = {
  // Three sliders, as in the bench it opens.
  change: ['0 0 120 96', slider(22, 78, 1) + slider(48, 40, -1) + slider(74, 92, 1)],
  // Many tries, one of them in the sight.
  optimizer: ['0 0 120 96', `
    <path class="a-dim" d="M12 84V12M12 84H110"/>
    ${[[24, 70], [34, 58], [30, 44], [46, 66], [52, 50], [46, 34], [64, 58], [70, 72], [92, 60], [98, 76], [62, 40]].map(([x, y]) => `<circle class="a-dot" cx="${x}" cy="${y}" r="3"/>`).join('')}
    <g class="a-sight"><circle class="a-line" cx="86" cy="28" r="14"/><path class="a-line" d="M86 7v9M86 40v9M65 28h9M98 28h9"/><circle class="a-solid" cx="86" cy="28" r="5"/></g>`],
};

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

export const wayArt = (id) => (id === 'analyst' ? analystBot('idle', 'is-door') : drawing(...WAYS[id]));
export const goalArt = (id) => drawing(...GOALS[id], 'is-goal');

const EYES = {
  idle: '<rect x="66" y="82" width="13" height="19" rx="6.5"/><rect x="101" y="82" width="13" height="19" rx="6.5"/>',
  busy: '<rect x="64" y="88" width="17" height="7" rx="3.5"/><rect x="99" y="88" width="17" height="7" rx="3.5"/>',
  wait: '<circle cx="73" cy="91" r="9.5"/><circle cx="107" cy="91" r="9.5"/>',
  happy: '<path class="b-smile" d="M63 95q9.500-14 19 0M98 95q9.500-14 19 0"/>',
  sad: '<path class="b-smile" d="M63 88q9.500 11 19 0M98 88q9.500 11 19 0"/>',
};

/** The Analyst: the app's own bot (editor-hud.js botMark), full size, with a chart on its chest. */
export function analystBot(mood = 'idle', className = '') {
  return drawing('0 0 180 206', `
    <ellipse class="b-floor" cx="90" cy="196" rx="58" ry="8"/>
    <g class="b-all">
      <path class="b-arm" d="M36 150q-18 8-16 28M144 150q18 8 16 28"/>
      <rect class="b-body" x="42" y="136" width="96" height="54" rx="22"/>
      <g class="b-chart"><rect x="66" y="164" width="9" height="14" rx="2"/><rect x="79" y="156" width="9" height="22" rx="2"/><rect x="92" y="160" width="9" height="18" rx="2"/><rect x="105" y="149" width="9" height="29" rx="2"/></g>
      <g class="b-head">
        <path class="b-stalk" d="M90 40V24"/><circle class="b-lamp" cx="90" cy="18" r="7"/>
        <rect class="b-ear" x="16" y="74" width="14" height="34" rx="7"/><rect class="b-ear" x="150" y="74" width="14" height="34" rx="7"/>
        <rect class="b-skull" x="26" y="40" width="128" height="100" rx="38"/>
        <rect class="b-visor" x="44" y="62" width="92" height="58" rx="27"/>
        <g class="b-eyes is-${mood}">${EYES[mood] ?? EYES.idle}</g>
      </g>
    </g>`, `bot is-${mood} ${className}`.trim());
}

export function followPointer(el) {
  const bot = el.querySelector('.bot');
  if (!bot || matchMedia('(prefers-reduced-motion: reduce)').matches) return el;
  const look = (x, y) => { bot.style.setProperty('--look-x', `${x.toFixed(1)}px`); bot.style.setProperty('--look-y', `${y.toFixed(1)}px`); };
  el.addEventListener('pointermove', (event) => {
    const at = bot.getBoundingClientRect();
    const [dx, dy] = [event.clientX - (at.left + at.width / 2), event.clientY - (at.top + at.height * 0.44)];
    const far = Math.hypot(dx, dy) || 1;
    const reach = Math.min(1, far / 160);
    look((dx / far) * reach * 13, (dy / far) * reach * 8);
  });
  el.addEventListener('pointerleave', () => look(0, 0));
  return el;
}

/** A small robot arm, for the upgrades: the icon set has none. */
export const robotArm = () => drawing('0 0 24 24', '<path d="M4 21h9M8.500 21v-4M8.500 13 12 6M12 6l6.500 3M18.500 9v3M16.500 15v-3h4v3"/><circle cx="8.500" cy="15" r="2"/><circle cx="12" cy="6" r="2"/>', 'is-arm');
