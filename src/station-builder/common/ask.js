// The page's own questions, in place of the browser's: ask() before something goes, askName() for a
// name, tell() for something to do first. Each opens one <dialog> and gives a promise.
import { h, icon } from './dom.js';
import './ask.css';

let count = 0;

/** `body(done)`: what stands under the title; `done(value)` closes the dialog with an answer, Escape gives `none`. */
function open({ title, text, mark, tone, none, body }) {
  return new Promise((resolve) => {
    const id = `ag-ask-${count += 1}`;
    let answer = none;
    const done = (value) => { answer = value; dialog.close(); };
    const dialog = h('dialog', { class: `ag-ask${tone ? ` is-${tone}` : ''}`, 'aria-labelledby': id },
      h('div', { class: 'ag-ask-head' }, h('span', { class: 'ag-ask-mark' }, icon(mark, 20)),
        h('div', {}, h('h2', { id }, title), text && h('p', {}, text))),
      body(done));
    // A click beside it is a no. The press has to start there too: a selection dragged out of the box is not a click.
    let pressed = false;
    dialog.addEventListener('pointerdown', (event) => { pressed = event.target === dialog; });
    dialog.addEventListener('click', (event) => { if (pressed && event.target === dialog) done(none); });
    // Escape closes this only, not the 3D view under it.
    dialog.addEventListener('keydown', (event) => event.stopPropagation());
    dialog.addEventListener('close', () => { dialog.remove(); resolve(answer); });
    document.body.append(dialog);
    dialog.showModal();
    dialog.querySelector('[data-first]')?.focus();
    dialog.querySelector('input')?.select();
  });
}

const button = (text, attrs) => h('button', { type: 'button', class: 'ag-btn', ...attrs }, text);

/** A yes or no before something goes. True for yes. */
export const ask = ({ title, text, yes, no = 'Keep it', mark = 'trash-2' }) => open({
  title, text, mark, tone: 'danger', none: false,
  body: (done) => h('footer', {}, button(no, { 'data-first': true, onclick: () => done(false) }), button(yes, { class: 'ag-btn is-danger', onclick: () => done(true) })),
});

/** A name for something kept. The name, or null when there is none. */
export const askName = ({ title, text, value = '', yes = 'Save' }) => open({
  title, text, mark: 'folder', none: null,
  body: (done) => {
    const input = h('input', { class: 'ag-input', value, maxlength: 80, 'aria-label': 'Name', 'data-first': true, oninput: () => { save.disabled = !input.value.trim(); } });
    const save = h('button', { type: 'submit', class: 'ag-btn is-primary', disabled: !value.trim() }, yes);
    return h('form', { novalidate: true, onsubmit: (event) => { event.preventDefault(); if (input.value.trim()) done(input.value.trim()); } },
      input, h('footer', {}, button('Cancel', { onclick: () => done(null) }), save));
  },
});

/** Something to do first, with the command that does it. */
export const tell = ({ title, text, code, mark = 'server' }) => open({
  title, text, mark, none: null,
  body: (done) => [code && h('code', {}, code), h('footer', {}, button('Got it', { class: 'ag-btn is-primary', 'data-first': true, onclick: () => done(null) }))],
});
