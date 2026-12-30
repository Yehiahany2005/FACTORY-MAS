// The way into Line Edits, on the Simulation step: the line in use in a picture, the Editor Agent, and the
// three sections it opens on. Every button here opens the room over the whole window at once.
//
//   lineDoor(state, open)      open({ at }): line-room.js openLineEdits
import { h, icon } from '../../common/dom.js';
import { placePicture } from '../build/step-pictures.js';
import { botMark } from '../simulation/editor-hud.js';
import { nameOf } from '../simulation/versions-model.js';
import { turnOf } from './line-model.js';
import { SECTIONS } from './line-room.js';
import './line-door.css';

/** What waits inside, or null: { text, go }. */
function inside(build) {
  const { turn, draft } = turnOf(build);
  const version = draft && `Version ${draft.n}`;
  switch (turn?.status) {
    case 'reading': return { text: 'The Editor Agent is reading your request', go: 'See it' };
    case 'asks': return { text: 'The Editor Agent has a question for you', go: 'Answer it' };
    case 'plan': return { text: 'A plan waits for your yes', go: 'Read the plan' };
    case 'approve': return { text: `${version} waits for you to approve its documents`, go: 'Look at them' };
    case 'making': return { text: `${version ?? 'A new version'} is being made`, go: 'Watch it' };
    case 'made': return { text: `${version} is ready: keep it or throw it away`, go: 'Look at it' };
    case 'begun': return { text: `${version} is begun and not made yet`, go: 'Go on with it' };
    case 'failed': case 'stopped': return { text: `${version ?? 'The last change'} didn't get finished`, go: 'See why' };
    default: return null;
  }
}

export function lineDoor(state, open) {
  const { build } = state;
  const { versions } = build;
  const waits = inside(build);
  const picture = h('span', { class: 'ld-picture', 'aria-hidden': 'true' });
  placePicture(`/src/station/generated/${versions.line}`, 'line').then((src) => { if (src) picture.append(h('img', { src, alt: '', decoding: 'async' })); });
  return h('section', { class: `ld${waits ? ' is-waiting' : ''}`, 'aria-labelledby': 'ld-title' },
    picture,
    h('div', { class: 'ld-say' },
      h('span', { class: 'ld-bot', 'aria-hidden': 'true' }, botMark(34)),
      h('div', {},
        h('h2', { id: 'ld-title' }, 'Line Edits'),
        h('p', {}, waits ? waits.text : 'Say what should change. The Editor Agent changes it in 3D, in the documents and in the simulation.'),
        h('small', {}, `In use: ${versions.default === 1 ? 'the original' : nameOf(versions.list, versions.default)}`))),
    h('div', { class: 'ld-ways' },
      h('button', { type: 'button', class: 'ag-btn is-primary is-large ld-go', onclick: () => open({ at: 'line' }) }, icon('maximize-2', 16), waits ? waits.go : 'Enter Line Edits'),
      h('div', { class: 'ld-sections', role: 'group', 'aria-label': 'Open Line Edits on' }, SECTIONS.map(([at, name, label, title]) => h('button', { type: 'button', title, 'aria-label': title, onclick: () => open({ at }) }, icon(name, 15), label)))));
}
