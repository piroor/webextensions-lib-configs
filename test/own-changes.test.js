// Tests that notifications about own changes never revert newer values. Storage
// areas are mocked to notify changes asynchronously, in the order of writes.
// Run with "make test".
'use strict';

const assert = require('assert');
const path = require('path');
const src = require('fs').readFileSync(path.join(__dirname, '../Configs.js'), 'utf8');

const listeners = [];
let queue = [];
let notifies = true;

function createArea(areaName) {
  const data = {};
  const notify = (key, oldValue, newValue) => {
    if (!notifies || oldValue === newValue)
      return;
    const change = {};
    if (oldValue !== undefined)
      change.oldValue = oldValue;
    if (newValue !== undefined)
      change.newValue = newValue;
    queue.push([{ [key]: change }, areaName]);
  };
  return {
    data,
    get: async () => ({ ...data }),
    set: async values => {
      for (const [key, value] of Object.entries(values)) {
        notify(key, data[key], value);
        data[key] = value;
      }
    },
    remove: async keys => {
      for (const key of [].concat(keys)) {
        notify(key, data[key], undefined);
        delete data[key];
      }
    },
  };
}

const local = createArea('local');
const sync = createArea('sync');
global.browser = {
  storage: { local, sync, onChanged: { addListener: listener => listeners.push(listener) } },
  runtime: { sendMessage: async () => [], onMessage: { addListener() {} } },
};
global.location = { href: 'x' };
const Configs = new Function(`${src}\nreturn Configs;`)();

const configs = new Configs({ synced: 1, localOnly: 1 }, { localKeys: ['localOnly'] });
const observed = [];
configs.$addObserver(key => observed.push(key));

const wait = (ms = 20) => new Promise(resolve => setTimeout(resolve, ms));

// delivers notifications one by one, with checking the value after each
async function deliver(key, expected) {
  await wait();
  while (queue.length > 0) {
    const [changes, areaName] = queue.shift();
    listeners[0](changes, areaName);
    assert.strictEqual(configs[key], expected, `after a notification: ${areaName} ${JSON.stringify(changes)}`);
    await wait();
  }
}

// waits for the failsafe and throttled notifications to observers
async function settle(key, expected) {
  await deliver(key, expected);
  await wait(600);
  await deliver(key, expected);
  assert.strictEqual(configs[key], expected, 'after all');
}

const stored = (area, key) => key in area.data ? area.data[key] : 'none';

const tests = {
  async 'resetting to the default and changing again'(key) {
    configs[key] = 5;
    await settle(key, 5);
    configs[key] = 1;
    configs[key] = 7;
    await settle(key, 7);
    assert.strictEqual(stored(local, key), 7);
  },
  async 'changing multiple times in short time'(key) {
    for (const value of [3, 1, 4, 1, 5])
      configs[key] = value;
    await settle(key, 5);
    assert.strictEqual(stored(local, key), 5);
  },
  async 'resetting after changes'(key) {
    configs[key] = 3;
    configs[key] = 1;
    await settle(key, 1);
    assert.strictEqual(stored(local, key), 'none');
  },
  async 'writes without notification'(key) {
    configs.$reset(key); // nothing is changed in the storage
    configs[key] = 7;
    await settle(key, 7);
    assert.strictEqual(stored(local, key), 7);
  },
  async 'changes by others after own changes'(key) {
    configs[key] = 3;
    await settle(key, 3);
    await local.set({ [key]: 8 });
    await settle(key, 8);
    await local.remove([key]);
    await settle(key, 1);
  },
  async 'observers are notified even if own changes are not notified'(key) {
    notifies = false;
    observed.length = 0;
    configs[key] = 9;
    await settle(key, 9);
    notifies = true;
    assert(observed.includes(key));
  },
};

(async () => {
  await configs.$loaded;
  await wait(600);
  queue = [];
  let failures = 0;
  for (const [name, test] of Object.entries(tests)) {
    for (const key of ['localOnly', 'synced']) {
      notifies = true;
      configs.$reset(key);
      await wait(600);
      queue = [];
      await local.remove([key]);
      await sync.remove([key]);
      queue = [];
      try {
        await test(key);
        console.log(`OK  ${name} (${key})`);
      }
      catch(error) {
        failures++;
        console.log(`NG  ${name} (${key}): ${error.message}`);
      }
    }
  }
  process.exit(failures > 0 ? 1 : 0);
})();
