// 三端一致性：同一算例经 WASM 与原生 MCP design 输出比对 metrics/checks。
import { readFileSync } from 'fs';
import { execSync } from 'child_process';
const input = JSON.parse(readFileSync(new URL('./sample-input.json', import.meta.url), 'utf8'));
const pkg = await import('../app-web/src/engine-pkg/engine_wasm.js');
await pkg.default(readFileSync(new URL('../app-web/src/engine-pkg/engine_wasm_bg.wasm', import.meta.url)));
const wasmOut = JSON.parse(pkg.design_json(JSON.stringify(input)));
const req = JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'design',arguments:input}});
const nativeRaw = execSync('./target/debug/mcp-server', {input: req+'\n', cwd: new URL('..', import.meta.url).pathname}).toString();
const nativeOut = JSON.parse(JSON.parse(nativeRaw).result.content[0].text);
const pick = o => JSON.stringify({m:o.metrics,c:o.checks.map(x=>x.status),b:o.bom.map(x=>x.amountCny)});
if (pick(wasmOut) !== pick(nativeOut)) { console.error('MISMATCH', pick(wasmOut), pick(nativeOut)); process.exit(1); }
console.log('CONSISTENCY OK', wasmOut.metrics);
