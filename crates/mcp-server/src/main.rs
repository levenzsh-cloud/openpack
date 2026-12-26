//! PackEngine MCP Server 骨架：stdio JSON-RPC（MCP 协议子集），只读查/算工具。
//! 工具：design / reverse / current_selection / standard_cells。
//! 写操作纪律（V1）：AI 生成方案默认草稿，预览—确认后落版，本骨架不落版。
use serde_json::{json, Value};
use std::io::{BufRead, Write};

fn main() {
    let stdin = std::io::stdin();
    let mut stdout = std::io::stdout();
    for line in stdin.lock().lines() {
        let line = match line {
            Ok(l) => l,
            Err(_) => break,
        };
        if line.trim().is_empty() {
            continue;
        }
        let req: Value = match serde_json::from_str(&line) {
            Ok(v) => v,
            Err(_) => continue,
        };
        let id = req.get("id").cloned().unwrap_or(Value::Null);
        let method = req.get("method").and_then(|m| m.as_str()).unwrap_or("");
        let result = match method {
            "initialize" => {
                json!({"protocolVersion":"2025-11-25","capabilities":{"tools":{}},"serverInfo":{"name":"pack-engine","version":engine_schema::ENGINE_VERSION}})
            }
            "tools/list" => json!({"tools":[
                {"name":"design","description":"结构化需求 -> 完整电池包方案（排布/走线/校核/BOM/报价/导出）","inputSchema":{"type":"object"}},
                {"name":"reverse","description":"目标电压/容量 -> 候选构型","inputSchema":{"type":"object","properties":{"targetVoltageV":{"type":"number"},"targetCapacityAh":{"type":"number"}}}},
                {"name":"current_selection","description":"计划电流 -> 线径/连接器/连接片建议","inputSchema":{"type":"object","properties":{"currentA":{"type":"number"},"series":{"type":"integer"}}}},
                {"name":"standard_cells","description":"标准电芯库","inputSchema":{"type":"object"}}
            ]}),
            "tools/call" => {
                let params = req.get("params").cloned().unwrap_or(json!({}));
                let name = params.get("name").and_then(|n| n.as_str()).unwrap_or("");
                let args = params.get("arguments").cloned().unwrap_or(json!({}));
                let text = call_tool(name, &args);
                json!({"content":[{"type":"text","text":text}],"isError":false})
            }
            "ping" => json!({}),
            _ => json!({"error":{"code":-32601,"message":"method not found"}}),
        };
        let resp = if method == "notifications/initialized" {
            continue;
        } else {
            json!({"jsonrpc":"2.0","id":id,"result":result})
        };
        let _ = writeln!(stdout, "{}", resp);
        let _ = stdout.flush();
    }
}

fn call_tool(name: &str, args: &Value) -> String {
    match name {
        "design" => match serde_json::from_value::<engine_schema::DesignInput>(args.clone()) {
            Ok(input) => serde_json::to_string(&engine_core::design(&input)).unwrap_or_default(),
            Err(e) => format!("{{\"error\":\"invalid DesignInput: {}\"}}", e),
        },
        "reverse" => {
            let v = args
                .get("targetVoltageV")
                .and_then(|x| x.as_f64())
                .unwrap_or(48.0);
            let ah = args
                .get("targetCapacityAh")
                .and_then(|x| x.as_f64())
                .unwrap_or(200.0);
            serde_json::to_string(&engine_core::reverse(v, ah)).unwrap_or_default()
        }
        "current_selection" => {
            let a = args
                .get("currentA")
                .and_then(|x| x.as_f64())
                .unwrap_or(50.0);
            let s = args.get("series").and_then(|x| x.as_u64()).unwrap_or(16) as u32;
            serde_json::to_string(&engine_core::current_selection(a, s)).unwrap_or_default()
        }
        "standard_cells" => {
            serde_json::to_string(&engine_core::standard_cells()).unwrap_or_default()
        }
        _ => "{\"error\":\"unknown tool\"}".to_string(),
    }
}
