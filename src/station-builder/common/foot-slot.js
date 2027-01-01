// The footer's right-hand place while the simulation is open: main.js puts it into the footer, the
// simulation fills it (steps/simulation/config-dock.js). One element, kept across repaints.
import { h } from './dom.js';

export const footSlot = h('div', { class: 'ag-stepfoot-slot' });
