/*
 * A look change of the product itself, without Claude (the Mock editor, mock.mjs): written into the
 * product's own files, so every station that makes, carries or fits the part shows it.
 *
 *   productEdit({ read, targets, looks, context }) → { edits, spec, note } or { refuse }
 *
 * Two ways, by what the part's colour is:
 *   a paint (a strong colour: the bike's red)   the one number in the product's code that says it is
 *             changed, so the spray booth sprays the new colour too. All that has this paint changes
 *   anything else (black, grey, a size, a finish, hiding)   the part by its name: a short list of
 *             looks in product/index.js, put on whatever the product's functions hand out
 */
const INDEX = 'product/index.js';
const DOC = 'product/PRODUCT.md';
const START = '// Looks changed by the user, by the part\'s name; put on everything the functions below hand out.';
const MOST_LITERALS = 3;

const hex = (value) => `0x${value.toString(16).padStart(6, '0')}`;
const css = (value) => `#${value.toString(16).padStart(6, '0')}`;
const spoken = (name) => name.replace(/_/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
const strong = (color) => {
  const channels = [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16));
  return Math.max(...channels) - Math.min(...channels) > 60;
};

/** The colour most of the part shows: of its biggest mesh. */
function mainColour(target) {
  const area = ({ size }) => { const [, b, c] = [...(size ?? [0, 0, 0])].sort((x, y) => x - y); return b * c; };
  return target.meshes.filter(({ color }) => /^#[0-9a-f]{6}$/i.test(color ?? '')).sort((a, b) => area(b) - area(a))[0]?.color.toLowerCase() ?? null;
}

/** Every line of the product's code that writes this colour, with the new one; null when that is no safe edit. */
function repaint(files, from, to) {
  const literal = new RegExp(`0x${from.slice(1)}\\b|#${from.slice(1)}\\b`, 'gi');
  const edits = files.filter(({ name }) => name.endsWith('.js')).flatMap(({ name, text }) => text.split('\n')
    .filter((line) => line.match(literal))
    .map((line) => ({ file: name, old: line, new: line.replace(literal, (found) => (found.startsWith('#') ? css(to) : hex(to))), once: text.split(line).length === 2 })));
  if (!edits.length || edits.length > MOST_LITERALS || edits.some((edit) => !edit.once)) return null;
  return edits.map(({ once, ...edit }) => edit);
}

const RESTYLE = `const lookOn = (base, rule, index) => {
  const looks = (base.userData.looks ??= {});
  if (!looks[index]) {
    looks[index] = base.clone();
    looks[index].userData = {};
    if (rule.colour != null) looks[index].color?.set(rule.colour);
    if (rule.shade) looks[index].color?.offsetHSL(0, 0, rule.shade);
    if (rule.finish && 'metalness' in base) Object.assign(looks[index], rule.finish);
  }
  return looks[index];
};
function restyle(made) {
  const top = made?.isObject3D ? made : made?.root?.isObject3D ? made.root : null;
  top?.traverse((part) => LOOKS.forEach((rule, index) => {
    if (part.name !== rule.part) return;
    if (rule.scale && !part.userData[\`scaled\${index}\`]) {
      part.userData[\`scaled\${index}\`] = true;
      part.scale.set(part.scale.x * rule.scale[0], part.scale.y * rule.scale[1], part.scale.z * rule.scale[2]);
    }
    if (rule.hide) part.visible = false;
    if (rule.colour == null && !rule.shade && !rule.finish) return;
    part.traverse((mesh) => {
      if (!mesh.isMesh || Array.isArray(mesh.material)) return;
      // The process may have given the mesh another material since (a new stage).
      if (mesh.material !== mesh.userData[\`look\${index}\`]) mesh.userData[\`plain\${index}\`] = mesh.material;
      const plain = mesh.userData[\`plain\${index}\`];
      mesh.material = !rule.from || \`#\${plain.color?.getHexString()}\` === rule.from ? lookOn(plain, rule, index) : plain;
      mesh.userData[\`look\${index}\`] = mesh.material;
    });
  }));
}
const styled = (make) => (...args) => {
  const made = make(...args);
  restyle(made);
  args.forEach(restyle);
  return made;
};
`;

/** The rules, written into product/index.js: the first time with the few lines that put them on. */
function rulesEdit(file, rules) {
  const text = rules.map((rule) => `  ${JSON.stringify(rule)},`).join('\n');
  if (file.text.includes(START)) return [{ file: INDEX, old: 'const LOOKS = [\n', new: `const LOOKS = [\n${text}\n` }];
  const imports = [...file.text.matchAll(/^import [^;]*;$/gm)].at(-1)?.[0];
  if (!imports) return null;
  // Whatever makes or changes the product, or hands out a part of it, keeps its name and its use.
  const functions = [...file.text.matchAll(/^export function ((?:create|set|to|remove)\w*)\(/gm)].map(([line, name]) => ({ line, name }));
  const passed = [...file.text.matchAll(/^export const (create\w*) = ([\w.]+);$/gm)].map(([line, name, from]) => ({ line, name, from }));
  if (!functions.length) return null;
  return [
    { file: INDEX, old: imports, new: `${imports}\n\n${START}\nconst LOOKS = [\n${text}\n];\n${RESTYLE}` },
    ...functions.map(({ line, name }) => ({ file: INDEX, old: line, new: `export function ${name}(...args) { return styled(${name}Plain)(...args); }\nfunction ${name}Plain(` })),
    ...passed.map(({ line, name, from }) => ({ file: INDEX, old: line, new: `export const ${name} = styled(${from});` })),
  ];
}

export function productEdit({ read, targets, looks, context }) {
  const { product } = read.line;
  const names = targets.map((target) => target.path.at(-1).name);
  const whole = names.includes(product.id);
  const index = context.files.find(({ name }) => name === INDEX);
  if (whole && (looks.scale || looks.hide)) return { refuse: 'The whole product keeps its size: every station and gripper is made for it. Choose one part of it.' };
  if (!index) return { refuse: 'The product\'s own file isn\'t there.' };

  const colours = [...new Set(targets.map(mainColour))];
  const onlyColour = looks.colour != null && !looks.shade && !looks.finish && !looks.scale && !looks.hide;
  const painted = onlyColour && colours.length === 1 && colours[0] && (whole || strong(colours[0])) ? repaint(context.files, colours[0], looks.colour) : null;
  let edits = painted;
  if (!edits) {
    const material = looks.colour != null || looks.shade || looks.finish;
    edits = rulesEdit(index, targets.map((target, at) => ({
      part: names[at],
      ...(material ? { from: mainColour(target) } : {}),
      ...(looks.colour != null ? { colour: looks.colour } : {}),
      ...(looks.shade ? { shade: looks.shade } : {}),
      ...(looks.finish ? { finish: looks.finish } : {}),
      ...(looks.scale ? { scale: looks.scale } : {}),
      ...(looks.hide ? { hide: true } : {}),
    })));
  }
  if (!edits) return { refuse: 'This product\'s code isn\'t in the shape the editor knows without Claude.' };

  // The product's description says it too: later stations are built from it.
  const said = [...new Set(names)].map(spoken).join(', ');
  const sentence = `${painted ? `${said[0].toUpperCase()}${said.slice(1)}, and all else in the same paint` : `${said[0].toUpperCase()}${said.slice(1)}`}: ${looks.words}${looks.colour != null ? ` (${css(looks.colour)})` : ''}, as the user asked.`;
  const doc = context.files.find(({ name }) => name === DOC);
  const title = doc?.text.match(/^# .*$/m)?.[0];
  if (title && doc.text.split(title).length === 2) edits.push({ file: DOC, old: title, new: `${title}\n\n**Changed since:** ${sentence}` });
  const spec = [Array.isArray(product.looks)
    ? { doc: 'line', op: 'add', path: '/product/looks/-', value: sentence }
    : { doc: 'line', op: 'replace', path: '/product/description', value: `${product.description} ${sentence}` }];
  return { edits, spec, note: painted ? 'Everything in the same paint changes with it, also where it is sprayed.' : '' };
}
