// 本物の画面を、ブラウザと通信なしで動かすための土台。
// ・画面の切り替えは App.vue に書いてある <RouterView> の行をそのまま使う
// ・画面の処理（script setup）は本物を読み込み、保存先だけ fake-client.mjs に差し替える
import { readFileSync } from 'node:fs';
import { parse, compileScript, compileTemplate } from '@vue/compiler-sfc';
import * as Vue from 'vue';
import { createRouter, createMemoryHistory, useRoute } from 'vue-router';

// 画面が残す途中経過（「🚀 受信したデータ」など）は出さない。node --test は結果も同じ出口で受け渡すため、
// 混み合うと文字と結果がくっついて読めなくなり、合っているテストが落ちる
console.log = () => {};

const SRC = new URL('../../src/', import.meta.url);
const read = (path) => readFileSync(new URL(path, SRC), 'utf8');
const FAKE = new URL('./fake-client.mjs', import.meta.url).href;
export const asModule = (code) => `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`;
const EMPTY = asModule('export default { render: () => null };');

// 通信する部品だけを差し替え、計算だけの部品は本物を使う
const NETWORK = /^(firebase\/.+|@\/firebase|\.\.\/firebase|@\/lib\/(approvalLog|invite|thread|userName|paymentAddedNotifications|settlement|settlementApi)(\.js)?)$/;
const resolveImport = (name, stubs) => {
  if (name === 'vue' || name === 'vue-router') return import.meta.resolve(name);
  if (NETWORK.test(name)) return FAKE;
  if (name.endsWith('.vue')) return stubs[name.split('/').at(-1)] || EMPTY;
  const path = name.replace(/^@\//, '').replace(/^\.\.\//, '');
  return new URL(path.endsWith('.js') ? path : `${path}.js`, SRC).href;
};
const rewrite = (code, stubs) => code.replace(/(from\s+)['"]([^'"]+)['"]/g, (_all, from, name) => `${from}${JSON.stringify(resolveImport(name, stubs))}`);
// part を渡すと、テンプレートのうちその部分だけを描く（渡さなければテンプレート全体は inlineTemplate のときだけ描く）
export async function loadScreen(path, { inlineTemplate = false, stubs = {}, part = null } = {}) {
  const { descriptor } = parse(read(path));
  const script = compileScript(descriptor, { id: 'screen-test', inlineTemplate });
  const url = asModule(rewrite(script.content, stubs));
  const component = (await import(url)).default;
  if (!inlineTemplate) component.render = () => null;
  if (part) {
    const source = descriptor.template.content.match(part)[0];
    const { code } = compileTemplate({ source, id: 'screen-test', filename: path, compilerOptions: { bindingMetadata: script.bindings, hoistStatic: false } });
    component.render = (await import(asModule(rewrite(code, stubs)))).render;
  }
  return { component, url };
}

// 画面から切り出した処理（composables など）を、保存先だけ差し替えて読み込む
export const loadModule = async (path) => import(asModule(rewrite(read(path).replaceAll("'./", `'@/${path.slice(0, path.lastIndexOf('/') + 1)}`), {})));

// 画面に出た文字とボタンだけを調べられる、ごく小さな表示先
const node = (tag, text = '') => ({ tag, text, props: {}, children: [], parent: null, options: [], addEventListener() {} }); // 後ろの2つは選択欄（select）のため
export const body = node('body');
const detach = (child) => {
  if (!child.parent) return;
  child.parent.children = child.parent.children.filter((c) => c !== child);
  child.parent = null;
};
const renderer = Vue.createRenderer({
  createElement: (tag) => node(tag),
  createText: (text) => node('#text', text),
  createComment: () => node('#comment'),
  setText: (target, text) => { target.text = text; },
  setElementText: (target, text) => { target.children = text ? [{ ...node('#text', text), parent: target }] : []; },
  insert: (child, parent, anchor) => {
    detach(child);
    const at = anchor ? parent.children.indexOf(anchor) : -1;
    parent.children.splice(at < 0 ? parent.children.length : at, 0, child);
    child.parent = parent;
  },
  remove: detach,
  parentNode: (target) => target.parent,
  nextSibling: (target) => target.parent?.children[target.parent.children.indexOf(target) + 1] || null,
  patchProp: (target, key, _before, value) => { target.props[key] = value; },
  querySelector: () => body,
});
export const textOf = (target = body) => (target.tag === '#text' ? target.text : target.children.map(textOf).join(' ')).replace(/\s+/g, ' ').trim();
export const walk = (target) => [target, ...target.children.flatMap(walk)];
export const buttons = (from = body) => walk(from).filter((n) => n.tag === 'button').map((n) => ({
  label: textOf(n) || n.props['aria-label'] || '',
  press: () => n.props.onClick({ target: n, currentTarget: n }),
}));
export const press = (label, from = body) => {
  const all = buttons(from);
  const found = all.filter((b) => b.label.includes(label));
  if (found.length !== 1) throw new Error(`「${label}」のボタンが${found.length}個: ${all.map((b) => b.label).join(' / ')}`);
  return found[0].press();
};
export const show = (component, props) => {
  const app = renderer.createApp({ render: () => Vue.h(component, props) });
  app.mount(node('root'));
  return app;
};

export const settled = async () => { for (let i = 0; i < 8; i++) await new Promise((resolve) => setImmediate(resolve)); };

// App.vue に書いてある2つの <RouterView>（チャット用の全画面と、<main class="app-main"> の中）で画面を切り替える
const appTemplate = parse(read('App.vue')).descriptor.template.content;
const fullScreen = appTemplate.match(/<RouterView v-if="[^>]*\/>/)[0];
const inShell = appTemplate.match(/<main class="app-main"[^>]*>([\s\S]*?)<\/main>/)[1].trim();
const shell = Vue.compile(`${fullScreen}<template v-else>${inShell}</template>`, { comments: false });
export async function openApp(routes, start) {
  const router = createRouter({ history: createMemoryHistory(), routes });
  await router.push(start);
  const app = renderer.createApp({ setup: () => ({ route: useRoute() }), render: shell });
  app.use(router);
  const root = node('root'); // body へ移さずに描いた中身は、ここに入る
  app.mount(root);
  await settled();
  // いま表示している画面の中身。画面が作り直されれば、別のものが返る
  const screen = () => app._instance.subTree.component.subTree.component;
  return {
    router,
    root,
    screen,
    state: () => screen().setupState,
    go: async (to) => { await router.push(to); await settled(); },
    close: () => app.unmount(),
  };
}
