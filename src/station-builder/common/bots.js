// The crew bots: one face per crew, drawn from plain shapes (styled in station-builder.css, .bot).
import { h } from './dom.js';

/**
 * A crew's bot, drawn from plain shapes so each crew reads differently at a glance:
 * spec talks (round head, eyes, a mouth that speaks), simulation scans (a wide visor with a sweep),
 * scene builds (square head, one camera lens, side bolts), running signals (a tower of lights).
 */
export function botHead(kind, size = '') {
  const face = {
    spec: [h('span', { class: 'bot-eyes' }, h('i'), h('i')), h('span', { class: 'bot-mouth' }, h('i'), h('i'), h('i'))],
    simulation: [h('span', { class: 'bot-scan' }, h('i'))],
    scene: [h('span', { class: 'bot-lens' }, h('i'))],
    running: [h('span', { class: 'bot-lights' }, h('i'), h('i'), h('i'))],
  }[kind] ?? [h('span', { class: 'bot-eyes' }, h('i'), h('i'))];
  return h('span', { class: `bot is-${kind} ${size}`.trim(), 'aria-hidden': 'true' },
    h('span', { class: 'bot-antenna' }),
    h('span', { class: 'bot-head' }, h('span', { class: 'bot-face' }, face)),
    h('span', { class: 'bot-neck' }));
}
