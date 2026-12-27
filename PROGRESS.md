# OpenPack 进度
- [x] S0 骨架：monorepo、contract v1、gate 脚本（fmt+clippy零警告+test+wasm+一致性+前端build）
- [x] S1 引擎 MVP：排布(直/错/BestFit枚举)、走线逐段校核、线序pinout、膨胀公差、支架/汇流片(材质可选)/辅料BOM、阶梯报价防漏项、DXF/STL/接线SVG/1:1纸样/报告导出、体检数据、需求反推、电流选型、红旗、超容公式预置；7单测绿
- [x] S2 Web端：四屏、shadcn三栏可拖动(react-resizable-panels)、Three.js真3D、HUD五格、体检中心、⌘K、分享链接#p=、本地工程库、PWA、手机抽屉；WASM引擎已接入(dist含engine-pkg)，TS兜底降级明示
- [~] S3 桌面：Tauri2壳+SQLite命令已写；本机Linux无webkit2gtk，未能本地构建验证（Mac/Win实机待验）
- [~] S4 打磨：爆炸动画/报价单预览/车间包ZIP已在Web端；截图验收进行中
- [x] MCP骨架：stdio JSON-RPC 实测 initialize/tools/list/tools/call 通过；三端一致性脚本 WASM vs 原生 metrics/checks/BOM 一致
遗留：rmcp官方SDK未接入（协议子集手写，V1替换）；STEP导入降级提示（未打包occt-import-js）、STEP写出V1；超容电气模型V1；拖箭头为视觉语言无真实拖拽复制手势；AI侧栏本地规则示例非真LLM；桌面未实机构建。
- Gate 全绿实测：fmt/clippy零警告/7单测/WASM构建/一致性OK/前端build零错误（JS 847kB gzip240kB）
- 桌面 cargo check 实测失败原因：本机缺 gdk-3.0/webkit2gtk 系统库（非代码错误），Mac/Windows 需实机验证
- 截图验收：本机无浏览器且 Chromium 下载失败，未能截图；Web dist 经 http 服务 curl 验证 index/wasm 200。3D手感/拖栏需 Mac 实机点验
- [x] Web完善1 STEP真导入：occt-import-js Worker动态加载（主包860kB/gzip244kB，occt JS 60kB+WASM 7.6MB独立chunk）；客户STEP实测（node脚本 scripts/step-import-test.mjs）：11.9MB、50零件/网格、154,158三角面、外廓640.9×280×155mm、解析25.4s、疑似阵列件258.6×130.6×19×8等；测量报告+零件清单+半透明叠加/隐藏/旋转90°/按外廓建箱
- [x] Web完善2 设计屏交互：拖箭头真实手势（绿±X增并联/蓝±Z增串联，幽灵预览+数量标注、Esc取消、松手成排、一次撤销；红+Y叠层预览，引擎多层V1未应用）、点选电芯同步卡、直/错排切换动画+差值chip、校核条目点击定位3D高亮、自建电芯跨工程、预设参数组、相机视角保持
- [x] Web完善3 接单/AI：需求表单校验（范围/箱体格式/客户，错误明示并拦截同步）、候选对比真实派生（颗数/重量/包体/余量/售价）、一键进设计/报价；AI侧栏 OpenAI兼容配置（baseUrl/模型/key只存本机）、LLM拆单JSON、未配置本地规则降级明示、改动diff确认才应用
- [x] Web完善4 报价/演示：报价单PDF真实导出（html2canvas+jsPDF动态chunk）、装配单.html进车间包ZIP（8件齐）、毛利红线可调并标低于红线阶梯；演示爆炸webm真实录制导出（canvas.captureStream+MediaRecorder，不支持时明示）
- [x] Web完善5 全局：⌘K扩至20+真实动作、工程库存/载入/复制/改名/删除、Ctrl+Z撤销、体检条目定位3D+一键修复真实生效（线序/支架/扩箱/换铜加宽/去报价确认）、PWA同源运行时缓存+导航回退、scripts/web-smoke.mjs产物冒烟
- 推送规则：迭代中不推远程（避免审批打断），Web最终确定后一次性 snapshot 推 easyspace-ai/openpack
- [x] Web缺口审计+补齐（对照3dpack 74项+增量21，docs/gap-audit.md）：P0 360°旋转(极角0..π)+视图组(等轴/前/后/顶/底/左/右/适配)+ViewCube、拖箭头三向真应用(红+Y引擎多层)+×N mm标注+琥珀角点改行列、顶栏箱体(拖面手柄5mm吸附/透明度)/标注(尺寸线+编号/铜排开关)/接线(点删铜排/端子A→B手工连/落点/恢复全部)/测量(点两颗中心距)、反推弹窗+导入顶栏入口；P1 多包并排/分层/复制、编号手改锁定、Shift框选多选+Del删除、起始角×走向、跨行抬升Z型、元器件六件套+BMS贴面/环氧垫、面板开孔四轮廓+展开预览+DXF四图层、包覆三层+剖切滑杆、截图PNG、预设分组批量、新建/打开/保存单文件工程、重做、电芯品牌/参数筛选/cm切换/自建全字段、参考件缩放、车间包分件STL、装配三段时序。引擎契约增补 layers/packs/startCorner/flow/terminalSameSide/customNumbers/excludedCells/wiring/components/cutouts/wrap+板厚折弯K，Rust/TS同口径，segment/check id对齐，WASM输出归一化适配。P2后置：多语言/STEP写出/云端库/OBJ/软包刀片/单颗自由摆放/每包独立参数/GIF/BMS自由拖（理由见审计文档）。
- 验证：gate全绿（fmt/clippy零警告/cargo test 19/19/WASM/一致性CONSISTENCY OK/前端build零错误，主包951kB gzip271kB）；scripts/web-logic-test.mjs 21断言绿；web-smoke OK。浏览器手感未验（本机无浏览器）：360°拖转到底部、拖箭头/角点/拖面手势、框选、接线点选、测量点选、截图下载需Mac实机点验。
- [x] 视频A/B缺口补齐（2026-12-27）：组件XYZ拖动吸附贴面+一键开孔跟随+滑杆双通道、开孔板面拖动+顶点编辑+工件投影轮廓开孔、手绘连接线拐点预览/双击完成、单片弯折旋转延长、单颗自由移动(cellOffsets)、Ctrl多选并联、保护板自动落面+拖动吸附、层间横移、显示控制/模块清单/顶栏底栏、品牌OpenPack排芯+logo深浅版；超容本版不做（字段保留）。验证见gate/e2e记录（提交信息）。
