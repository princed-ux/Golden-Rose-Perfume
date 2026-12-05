import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import * as shoppingMerge from '../src/lib/shopping-merge.ts';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const { createStore } = require('zustand/vanilla');
const { persist } = require('zustand/middleware');
const scopeSource = readFileSync(new URL('../src/lib/shopping-scope.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(scopeSource + '\nexport { activateShoppingScope, resolveGuestOffer, shoppingKey };', {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText;

function fixture() {
  const records = new Map();
  const storage = {
    async getItem(key) { return records.get(key) ?? null; },
    async setItem(key, value) { records.set(key, value); },
    async removeItem(key) { records.delete(key); },
  };
  const useShop = createStore(persist(() => ({ wishlist: [], bag: [] }), {
    name: 'legacy-shared',
    storage: { getItem: () => null, setItem() {}, removeItem() {} },
    skipHydration: true,
    onRehydrateStorage: () => (_state, error) => { if (error) throw error; },
  }));
  const dependencies = {
    react: require('react'),
    '@react-native-async-storage/async-storage': storage,
    '../components/commerce': { useShop, MAX_BAG_LINES: 100, MAX_QUANTITY: 10 },
    './shopping-merge': shoppingMerge,
  };
  const exports = {};
  new Function('require', 'exports', compiled)(name => {
    assert.ok(name in dependencies, 'Unexpected input ' + name);
    return dependencies[name];
  }, exports);
  return { ...exports, records, storage, store: useShop };
}

const choice = (name, quantity = 1) => ({
  wishlist: [{ productId: name, name }],
  bag: [{ productId: name, variantId: name + '-variant', name, quantity }],
});

test('account switches isolate existing choices and leave legacy data alone', async () => {
  const f = fixture();
  const guest = f.shoppingKey(null);
  const first = f.shoppingKey('first');
  const second = f.shoppingKey('second');
  f.records.set('legacy-shared', JSON.stringify({ state: choice('legacy') }));
  await f.activateShoppingScope(guest);
  f.store.setState(choice('guest'));
  const { offer } = await f.activateShoppingScope(first);
  assert.deepEqual(offer, choice('guest'));
  assert.deepEqual(f.store.getState().bag, []);
  await f.resolveGuestOffer(first, false);
  f.store.setState(choice('first'));
  const skipped = f.activateShoppingScope(guest);
  const latest = f.activateShoppingScope(second);
  assert.equal(await skipped, null);
  await latest;
  assert.deepEqual(f.store.getState().wishlist, []);
  f.store.setState(choice('second'));
  await f.activateShoppingScope(first);
  assert.deepEqual(f.store.getState(), choice('first'));
  await f.activateShoppingScope(guest);
  assert.deepEqual(f.store.getState(), choice('guest'));
  assert.deepEqual(JSON.parse(f.records.get('legacy-shared')).state, choice('legacy'));
});

test('sign-out during a successful guest transfer preserves the committed account snapshot', async () => {
  const f = fixture();
  const guest = f.shoppingKey(null);
  const account = f.shoppingKey('first');
  await f.activateShoppingScope(guest);
  f.store.setState(choice('guest', 2));
  await f.activateShoppingScope(account);
  f.store.setState(choice('existing'));
  await new Promise(resolve => setImmediate(resolve));

  const write = f.storage.setItem;
  let notifyStarted;
  const started = new Promise(resolve => { notifyStarted = resolve; });
  let releaseWrite;
  const delayed = new Promise(resolve => { releaseWrite = resolve; });
  f.storage.setItem = async (key, value) => {
    if (key === account) {
      notifyStarted();
      await delayed;
    }
    await write(key, value);
  };
  const transfer = f.resolveGuestOffer(account, true);
  await started;
  const signOut = f.activateShoppingScope(guest);
  releaseWrite();
  await transfer;
  await signOut;
  assert.deepEqual(f.store.getState().bag, []);
  await f.activateShoppingScope(account);
  assert.deepEqual(f.store.getState().bag.map(item => [item.name, item.quantity]), [
    ['existing', 1], ['guest', 2],
  ]);
});
