use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub fn design_json(input_json: &str) -> String {
    match serde_json::from_str::<engine_schema::DesignInput>(input_json) {
        Ok(input) => serde_json::to_string(&engine_core::design(&input))
            .unwrap_or_else(|e| format!("{{\"error\":\"{}\"}}", e)),
        Err(e) => format!("{{\"error\":\"invalid input: {}\"}}", e),
    }
}

#[wasm_bindgen]
pub fn reverse_json(target_voltage_v: f64, target_capacity_ah: f64) -> String {
    serde_json::to_string(&engine_core::reverse(target_voltage_v, target_capacity_ah))
        .unwrap_or_else(|_| "[]".to_string())
}

#[wasm_bindgen]
pub fn current_selection_json(current_a: f64, series: u32) -> String {
    serde_json::to_string(&engine_core::current_selection(current_a, series))
        .unwrap_or_else(|_| "{}".to_string())
}

#[wasm_bindgen]
pub fn engine_version() -> String {
    engine_schema::ENGINE_VERSION.to_string()
}
