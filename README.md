# PackEngine（暂名）· 非标电池包接单出图引擎

给中小非标电池包定制商的接单出图工具：客户给箱子尺寸和电压容量，
十分钟出排布、汇流片、钣金图、BOM 报价和客户演示动画。
一个 Rust 引擎核心，三端共用同一份代码（Web / 桌面 / MCP），保证三端一致。

## 结构
- `crates/engine-schema` 三端数据契约（JSON, schemaVersion=1）
- `crates/engine-core` 确定性引擎（排布/走线/校核/BOM/报价/导出，纯函数）
- `crates/engine-wasm` WASM 封装（Web/桌面 WebView）
- `crates/mcp-server` MCP stdio 服务（design/reverse/current_selection/standard_cells）
- `app-web` React+TS+Three.js 四屏（接单/设计/报价/演示）
- `app-desktop` Tauri 2 壳 + 本地 SQLite（私有价格/自有材料/工程库）

## 首次运行（Web）
```bash
# 1) Rust 工具链 + wasm-pack（一次性）
curl -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal --component rustfmt,clippy
export PATH="$HOME/.cargo/bin:$PATH"
rustup target add wasm32-unknown-unknown
# wasm-pack: https://rustwasm.github.io/wasm-pack/installer/
# 2) 构建引擎 WASM + 前端
wasm-pack build crates/engine-wasm --target web --out-dir ../../app-web/src/engine-pkg --release
cd app-web && npm install --no-audit --no-fund && npm run dev
# 浏览器打开终端输出的地址（默认 http://localhost:5173）
```
## 更新
```bash
git pull
wasm-pack build crates/engine-wasm --target web --out-dir ../../app-web/src/engine-pkg --release
cd app-web && npm install --no-audit --no-fund && npm run build
```
## Gate（全绿才算完成）
```bash
./scripts/gate.sh   # fmt + clippy零警告 + cargo test + wasm + 前端build
```
## MCP
```bash
cargo run -p mcp-server   # stdio JSON-RPC，tools: design/reverse/current_selection/standard_cells
```
## 桌面
```bash
cd app-desktop/src-tauri && cargo tauri dev   # 需 Tauri CLI 与平台 WebView 依赖（Win: WebView2，Mac: Xcode CLT，Linux: webkit2gtk-4.1）
```
## 口径与免责
载流/温升/膨胀为工程估算口径（公式透明，见 engine-core），快速模型只做初筛，
不承诺「软件查过=安全/合规」，制造前请人工复核。数据本地优先，私有价格不出本机。

## 拖拽 e2e 测试（Playwright，浏览器二进制不入仓）
```bash
cd app-web && npm install --no-audit --no-fund && npx playwright-core install chromium
npm run build && cd .. && node scripts/drag-e2e.mjs   # 真实指针拖箭头：+3列/-2列/叠层/步进/撤销
node scripts/web-logic-test.mjs                        # 含 dragMath 屏幕换算单测
```
