// loads the SDK's own protobuf classes out of its bundle
const fs=require('fs'),path=require('path'),Module=require('module');
const d=fs.realpathSync(process.env.SDK||'/home/user/w/ch/packages/provider-cursor/node_modules/@cursor/sdk')+'/dist/cjs/';
let s=fs.readFileSync(d+'index.js','utf8');
const i=s.lastIndexOf('module.exports=a})();');
// the bundle's require function: find "function X(t){var r=s[t];"-like runtime name via its .d helper
const m=[...s.matchAll(/;function (\w)\(\w\)\{(?:var|const|let) \w=\w\[\w\];if\(void 0!==\w\)return \w\.exports/g)].at(-1)||[...s.matchAll(/function (\w)\(\w\)\{(?:var|const|let) \w=\w\[\w\];if\(void 0!==\w\)/g)].at(-1);
if(!m)throw new Error('runtime not found');
s=s.slice(0,i)+`globalThis.__wr=${m[1]};`+s.slice(i);
const f=d+'index.js',mod=new Module(f,null);mod.filename=f;mod.paths=Module._nodeModulePaths(d);mod._compile(s,f);
module.exports=id=>globalThis.__wr(id);
