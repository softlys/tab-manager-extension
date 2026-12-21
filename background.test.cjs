const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

test('auto-close skips audible, recently used and newly active tabs', async () => {
  const closed = [];
  const listener = {addListener() {}};
  const items = [1,2,3,4].map(id => ({
    id, url:'https://example.org/', audible:id===1,
    lastAccessed:id===2 ? Date.now() : 1
  }));
  const chrome = {
    runtime:{onInstalled:listener}, alarms:{onAlarm:listener},
    storage:{local:{
      get:async defaults=>({...defaults, autoCloseEnabled:true, lastAccessed_2:1}),
      set:async ()=>{}
    }},
    tabs:{
      onUpdated:listener, onActivated:listener, onRemoved:listener,
      query:async ()=>items,
      get:async id=>({...items[id-1],active:id===3}),
      remove:async id=>closed.push(id)
    }
  };
  const ctx = vm.createContext({chrome, URL, console});
  vm.runInContext(fs.readFileSync('background.js','utf8'),ctx);
  await ctx.checkInactiveTabs();
  assert.deepEqual(closed,[4]);
});
