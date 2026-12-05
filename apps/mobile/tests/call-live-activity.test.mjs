import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';
import { callActivityAction } from '../src/call/call-activity-actions.ts';

// Execute the production layout without loading iOS modules. These stubs retain the
// native component types, action targets and accessibility labels for inspection.
const components = new Proxy({}, { get: (_, name) => name });
const modifiers = new Proxy({}, {
  get: (_, name) => name === 'shapes'
    ? { circle: () => ({ type: 'circle' }) }
    : (...args) => ({ name, args }),
});
const jsx = (type, props) => ({ type, props });
const dependencies = {
  'expo-widgets': { createLiveActivity: (_name, layout) => layout },
  '@expo/ui/swift-ui': components,
  '@expo/ui/swift-ui/modifiers': modifiers,
  'react/jsx-runtime': { jsx, jsxs: jsx },
};
const compiled = ts.transpileModule(readFileSync(new URL('../src/call/call-live-activity.tsx', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const exports = {};
new Function('require', 'exports', compiled)(name => {
  assert.ok(Object.hasOwn(dependencies, name), `Unexpected widget dependency: ${name}`);
  return dependencies[name];
}, exports);
const render = exports.default;
const nodes = node => !node || typeof node !== 'object' ? []
  : Array.isArray(node) ? node.flatMap(nodes)
    : [node, ...nodes(node.props?.children)];
const props = {
  callId: 'current-call', leadId: 'selected-mate',
  // Lead deliberately comes second: identity must follow the selected mate ID.
  mates: [{ id: 'other-mate', name: 'Kofi', shape: 'circle' }, { id: 'selected-mate', name: 'Kwame', shape: 'squircle' }],
  speakerId: null, startedAtMs: 1_800_000_000_000,
  isMuted: false, speakerOn: true, reconnecting: false, isDark: true,
};

test('every activity surface uses the selected mate’s saved shape and current name', () => {
  for (const [name, shape] of [['Kwame', 'squircle'], ['Ama', 'star']]) {
    const layout = render({ ...props, mates: [props.mates[0], { ...props.mates[1], name, shape }] }, {});
    for (const surface of ['banner', 'bannerSmall', 'compactLeading', 'minimal', 'expandedBottom']) {
      const content = nodes(layout[surface]);
      const portrait = content.find(node => node.type === 'Image' && node.props.assetName);
      assert.equal(portrait?.props.assetName, `MateShape_${shape}`, surface);
      assert.ok(portrait.props.modifiers.some(m => m.name === 'accessibilityLabel' && m.args[0] === `${name} avatar`));
      if (['banner', 'bannerSmall', 'expandedBottom'].includes(surface)) {
        assert.ok(content.some(node => node.type === 'Text' && node.props.children === `${name} + 1`), surface);
      }
    }
  }
});

test('Lock Screen and expanded Island expose native buttons targeting the active call', () => {
  for (const speakerOn of [true, false]) {
    const layout = render({ ...props, speakerOn }, {});
    for (const surface of ['banner', 'expandedBottom']) {
      const buttons = nodes(layout[surface]).filter(node => node.type === 'Button');
      assert.equal(buttons.length, 2, surface);
      const actions = buttons.map(button => callActivityAction({ source: 'native-current', target: button.props.target }, props.callId, 'native-current'));
      assert.deepEqual(actions, ['speaker', 'end']);
      assert.ok(buttons[0].props.modifiers.some(m => m.name === 'accessibilityLabel' && m.args[0] === (speakerOn ? 'Turn speaker off' : 'Turn speaker on')));
      assert.ok(buttons[1].props.modifiers.some(m => m.name === 'accessibilityLabel' && m.args[0] === 'End call'));
      for (const button of buttons) {
        assert.equal(callActivityAction({ source: 'native-current', target: button.props.target }, 'later-call', 'native-current'), null);
      }
    }
  }
});
