//! OpenPack 三端一致数据契约（engine-schema v1）。
//! Web / 桌面 / MCP 三端只通过本模块定义的结构与引擎通信；
//! 字段只增不改，破坏性变更升 `schema_version` 大版本。
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

fn default_one_u32() -> u32 {
    1
}
fn default_true() -> bool {
    true
}
fn default_plate_thickness_mm() -> f64 {
    1.5
}
fn default_bend_radius_mm() -> f64 {
    2.0
}
fn default_k_factor() -> f64 {
    0.42
}
fn default_epoxy_mm() -> f64 {
    1.0
}
fn default_foam_mm() -> f64 {
    2.0
}
fn default_shell_mm() -> f64 {
    1.5
}

pub const SCHEMA_VERSION: u32 = 1;
pub const ENGINE_VERSION: &str = "0.1.0";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DesignInput {
    pub schema_version: u32,
    pub scenario: String,
    pub target_voltage_v: f64,
    pub target_capacity_ah: f64,
    pub load_current_a: f64,
    pub quantity: u32,
    pub enclosure: Enclosure,
    pub cell: CellSpec,
    pub series: u32,
    pub parallel: u32,
    pub arrangement: Arrangement,
    pub cell_gap_mm: f64,
    pub busbar: BusbarSpec,
    pub bracket: BracketSpec,
    pub margin_mm: f64,
    /// 超容预留（V1）：目标电容（法拉）与功率（W），锂电方案为 None。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub supercap: Option<SupercapTarget>,
    /// 叠层数：每层完整 S×P，层间并联（电压不变、容量 ×layers×packs）。
    #[serde(default = "default_one_u32")]
    pub layers: u32,
    /// 并排包数（X 向并排，电气并联同上）。
    #[serde(default = "default_one_u32")]
    pub packs: u32,
    /// 编号起始角（坐标镜像）。
    #[serde(default)]
    pub start_corner: StartCorner,
    /// 编号走向：row-first 串组沿 Z、并联沿 X；col-first 转置。
    #[serde(default)]
    pub flow: Flow,
    /// true 时全部电芯极性同侧（polarity=+1），false 蛇形交替。
    #[serde(default)]
    pub terminal_same_side: bool,
    /// 锁定编号：cell index 字符串 -> label；冲突时后者顺延到未用号。
    #[serde(default)]
    pub custom_numbers: BTreeMap<String, u32>,
    /// 删除的电芯 index（不出现在 cells/BOM 电芯计数，相关 segment 跳过）。
    #[serde(default)]
    pub excluded_cells: Vec<u32>,
    /// 走线覆盖：删段 / 手工连接 / 总正总负落点。
    #[serde(default)]
    pub wiring: WiringSpec,
    /// 面板/箱体元器件（进 BOM，越界/干涉进校核）。
    #[serde(default)]
    pub components: Vec<ComponentSpec>,
    /// 面板开孔（DXF CUT 层同形输出，越界进校核）。
    #[serde(default)]
    pub cutouts: Vec<CutoutSpec>,
    /// 包覆三层（环氧板/泡棉/外壳）。
    #[serde(default)]
    pub wrap: WrapSpec,
    /// 翻转极性的电芯 index（在蛇形/同侧极性基础上取反）。
    #[serde(default)]
    pub flipped_cells: Vec<u32>,
    /// 每层整体横移错开量（index=layer，缺省 0），进余量/干涉校核。
    #[serde(default)]
    pub layer_offsets: Vec<LayerOffset>,
    /// 单片连接片覆盖：segment id -> 材质/宽/厚（缺省字段沿用全局 busbar）。
    #[serde(default)]
    pub segment_overrides: BTreeMap<String, SegmentOverride>,
    /// 单颗电芯自由移动偏移：cell index 字符串 -> 平面偏移（走线长度/干涉随之）。
    #[serde(default)]
    pub cell_offsets: BTreeMap<String, Waypoint>,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LayerOffset {
    #[serde(default)]
    pub x_mm: f64,
    #[serde(default)]
    pub z_mm: f64,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SegmentOverride {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub material: Option<BusbarMaterial>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub width_mm: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub thickness_mm: Option<f64>,
}

/// 手绘连接线拐点（包体平面坐标 mm，y 取端子高度）。
#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Waypoint {
    pub x_mm: f64,
    pub z_mm: f64,
    /// 手绘拐点高度（跨层斜拉）；缺省取两端层高均值。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub y_mm: Option<f64>,
}

/// 编号起始角：back = -Z 侧，front = +Z 侧，left = -X 侧，right = +X 侧。
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "kebab-case")]
pub enum StartCorner {
    #[default]
    BackLeft,
    BackRight,
    FrontLeft,
    FrontRight,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "kebab-case")]
pub enum Flow {
    #[default]
    RowFirst,
    ColFirst,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WiringSpec {
    #[serde(default)]
    pub removed_segment_ids: Vec<String>,
    #[serde(default)]
    pub manual_links: Vec<ManualLink>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub main_positive_cell: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub main_negative_cell: Option<u32>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ManualLink {
    pub from_cell: u32,
    pub to_cell: u32,
    /// 手绘拐点（空 = 直连）；长度按折线累加进校核/BOM。
    #[serde(default)]
    pub waypoints: Vec<Waypoint>,
    /// 手绘条带宽/厚（缺省用全局汇流片规格；单片覆盖优先）。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub width_mm: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub thickness_mm: Option<f64>,
}

/// 元器件：face 为所在面，u_mm/v_mm 为相对该面中心的偏移（mm）。
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ComponentSpec {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub kind: String,
    #[serde(default)]
    pub label: String,
    #[serde(default)]
    pub width_mm: f64,
    #[serde(default)]
    pub height_mm: f64,
    #[serde(default)]
    pub depth_mm: f64,
    /// 'front'|'back'|'left'|'right'|'top'|'bottom'
    #[serde(default)]
    pub face: String,
    #[serde(default)]
    pub u_mm: f64,
    #[serde(default)]
    pub v_mm: f64,
    #[serde(default)]
    pub price_cny: f64,
    /// 面内旋转（0/90/180/270），90/270 时宽高互换呈现。
    #[serde(default)]
    pub rotation_deg: f64,
    /// 一键开孔生成的关联开孔 id（组件挪动时开孔跟随）。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cutout_id: Option<String>,
}

/// 面板开孔：u_mm/v_mm 为相对该面中心的偏移（mm）。
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CutoutSpec {
    #[serde(default)]
    pub id: String,
    /// 'front'|'back'|'left'|'right'|'top'|'bottom'
    #[serde(default)]
    pub face: String,
    /// 'rect'|'round-rect'|'circle'|'polygon'
    #[serde(default)]
    pub shape: String,
    #[serde(default)]
    pub width_mm: f64,
    #[serde(default)]
    pub height_mm: f64,
    #[serde(default)]
    pub u_mm: f64,
    #[serde(default)]
    pub v_mm: f64,
    #[serde(default)]
    pub corner_radius_mm: f64,
    /// 多边形顶点（相对开孔中心 u/v mm）；非空时轮廓以顶点为准（DXF/3D 同形）。
    #[serde(default)]
    pub points: Vec<Waypoint>,
    /// 来源组件 id（一键开孔）或 'ref'（工件投影轮廓）。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_id: Option<String>,
}

/// 包覆三层：pack 宽深各 +2*(三层和)，高 +三层和（顶部）。
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WrapSpec {
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default = "default_epoxy_mm")]
    pub epoxy_mm: f64,
    #[serde(default = "default_foam_mm")]
    pub foam_mm: f64,
    #[serde(default = "default_shell_mm")]
    pub shell_mm: f64,
}

impl Default for WrapSpec {
    fn default() -> Self {
        Self {
            enabled: true,
            epoxy_mm: default_epoxy_mm(),
            foam_mm: default_foam_mm(),
            shell_mm: default_shell_mm(),
        }
    }
}

impl WrapSpec {
    /// 单侧包覆总厚（关闭时为 0）。
    pub fn total_mm(&self) -> f64 {
        if self.enabled {
            self.epoxy_mm.max(0.0) + self.foam_mm.max(0.0) + self.shell_mm.max(0.0)
        } else {
            0.0
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SupercapTarget {
    pub capacitance_f: f64,
    pub power_w: f64,
    pub voltage_max_v: f64,
    pub voltage_min_v: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Enclosure {
    pub inner_width_mm: f64,
    pub inner_depth_mm: f64,
    pub inner_height_mm: f64,
    pub shape: EnclosureShape,
    #[serde(default)]
    pub extension_width_mm: f64,
    #[serde(default)]
    pub extension_depth_mm: f64,
    /// 钣金板厚（DXF 展开中性层修正用）。
    #[serde(default = "default_plate_thickness_mm")]
    pub plate_thickness_mm: f64,
    /// 折弯内半径。
    #[serde(default = "default_bend_radius_mm")]
    pub bend_radius_mm: f64,
    /// K 因子（中性层位置系数）。
    #[serde(default = "default_k_factor")]
    pub k_factor: f64,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum EnclosureShape {
    Rect,
    LShape,
    TShape,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CellSpec {
    pub id: String,
    pub name: String,
    pub chemistry: String,
    pub form: CellForm,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub diameter_mm: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub width_mm: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub depth_mm: Option<f64>,
    pub height_mm: f64,
    pub capacity_ah: f64,
    pub nominal_voltage_v: f64,
    pub weight_g: f64,
    pub price_cny: f64,
    pub internal_resistance_mohm: f64,
    /// 超容单体预留：电容（法拉）。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub capacitance_f: Option<f64>,
}

impl CellSpec {
    /// 单体占地宽（X 向，mm）。
    pub fn footprint_w(&self) -> f64 {
        self.diameter_mm.or(self.width_mm).unwrap_or(0.0)
    }
    /// 单体占地深（Z 向，mm）。
    pub fn footprint_d(&self) -> f64 {
        self.diameter_mm.or(self.depth_mm).unwrap_or(0.0)
    }
}

impl Default for CellSpec {
    fn default() -> Self {
        Self {
            id: String::new(),
            name: String::new(),
            chemistry: String::new(),
            form: CellForm::Cylindrical,
            diameter_mm: None,
            width_mm: None,
            depth_mm: None,
            height_mm: 0.0,
            capacity_ah: 0.0,
            nominal_voltage_v: 0.0,
            weight_g: 0.0,
            price_cny: 0.0,
            internal_resistance_mohm: 0.0,
            capacitance_f: None,
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum CellForm {
    Cylindrical,
    Prismatic,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum Arrangement {
    Straight,
    Staggered,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BusbarSpec {
    pub material: BusbarMaterial,
    pub width_mm: f64,
    pub thickness_mm: f64,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum BusbarMaterial {
    Copper,
    Nickel,
    NickelPlatedSteel,
    CopperNickel,
    Aluminum,
}

impl BusbarMaterial {
    /// 电阻率（Ω·mm²/m，20°C 工程常用值，口径透明可查）。
    pub fn resistivity(&self) -> f64 {
        match self {
            BusbarMaterial::Copper => 0.0175,
            BusbarMaterial::Aluminum => 0.0283,
            BusbarMaterial::CopperNickel => 0.030,
            BusbarMaterial::Nickel => 0.0699,
            BusbarMaterial::NickelPlatedSteel => 0.14,
        }
    }
    pub fn label(&self) -> &'static str {
        match self {
            BusbarMaterial::Copper => "铜 T2",
            BusbarMaterial::Nickel => "纯镍",
            BusbarMaterial::NickelPlatedSteel => "镀镍钢",
            BusbarMaterial::CopperNickel => "铜镍复合",
            BusbarMaterial::Aluminum => "铝 1060",
        }
    }
    /// 材料单价估算（元/kg，报价口径，可被私有价格库覆盖）。
    pub fn price_per_kg_cny(&self) -> f64 {
        match self {
            BusbarMaterial::Copper => 78.0,
            BusbarMaterial::Nickel => 165.0,
            BusbarMaterial::NickelPlatedSteel => 28.0,
            BusbarMaterial::CopperNickel => 95.0,
            BusbarMaterial::Aluminum => 24.0,
        }
    }
    pub fn density_g_cm3(&self) -> f64 {
        match self {
            BusbarMaterial::Copper => 8.96,
            BusbarMaterial::Nickel => 8.9,
            BusbarMaterial::NickelPlatedSteel => 7.85,
            BusbarMaterial::CopperNickel => 8.9,
            BusbarMaterial::Aluminum => 2.7,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BracketSpec {
    pub enabled: bool,
    pub wall_mm: f64,
    pub height_mm: f64,
    pub price_per_cell_cny: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DesignOutput {
    pub schema_version: u32,
    pub engine_version: String,
    pub ok: bool,
    pub cells: Vec<PlacedCell>,
    pub metrics: Metrics,
    pub margins_mm: Margins,
    pub busbar_segments: Vec<BusbarSegment>,
    pub balance_leads: Vec<BalanceLead>,
    pub checks: Vec<Check>,
    pub bom: Vec<BomLine>,
    pub quote: Quote,
    pub wiring_svg: String,
    pub exports: Exports,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PlacedCell {
    pub index: u32,
    pub series_index: u32,
    pub parallel_index: u32,
    pub x_mm: f64,
    pub z_mm: f64,
    pub y_mm: f64,
    /// +1 正极朝上 / -1 负极朝上（蛇形翻转）。
    pub polarity: i32,
    #[serde(default)]
    pub layer_index: u32,
    #[serde(default)]
    pub pack_index: u32,
    /// 显示编号（默认 index+1，可被 customNumbers 锁定）。
    #[serde(default)]
    pub label: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Metrics {
    pub cell_count: u32,
    pub voltage_v: f64,
    pub capacity_ah: f64,
    pub energy_kwh: f64,
    pub pack_width_mm: f64,
    pub pack_depth_mm: f64,
    pub pack_height_mm: f64,
    pub weight_kg: f64,
    pub cost_cny: f64,
    pub unit_price_cny: f64,
    /// 单层单包网格行数（Z 向格数）：row-first = S，col-first = P。
    #[serde(default)]
    pub rows: u32,
    /// 单层单包网格列数（X 向格数）：row-first = P，col-first = S。
    #[serde(default)]
    pub cols: u32,
    #[serde(default = "default_one_u32")]
    pub layers: u32,
    #[serde(default = "default_one_u32")]
    pub packs: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Margins {
    pub left: f64,
    pub right: f64,
    pub front: f64,
    pub back: f64,
    pub top: f64,
    pub bottom: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BusbarSegment {
    /// 手绘拐点回显（仅手工段，3D/接线图按折线渲染）。
    #[serde(default)]
    pub waypoints: Vec<Waypoint>,
    pub id: String,
    pub from_cell: u32,
    pub to_cell: u32,
    pub kind: SegmentKind,
    pub length_mm: f64,
    pub current_a: f64,
    pub voltage_drop_mv: f64,
    pub temperature_rise_c: f64,
    pub status: CheckStatus,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum SegmentKind {
    Series,
    Parallel,
    MainPositive,
    MainNegative,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BalanceLead {
    pub pin: u32,
    pub label: String,
    pub cell_index: u32,
    pub expected_voltage_v: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Check {
    pub id: String,
    pub category: CheckCategory,
    pub status: CheckStatus,
    pub title: String,
    pub detail: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fix: Option<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum CheckCategory {
    Assembly,
    Structure,
    Electrical,
    Wiring,
    Drawing,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum CheckStatus {
    Pass,
    Warn,
    Fail,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BomLine {
    pub name: String,
    pub spec: String,
    pub quantity: f64,
    pub unit: String,
    pub unit_price_cny: f64,
    pub amount_cny: f64,
    pub source: BomSource,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum BomSource {
    Owned,
    Purchase,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Quote {
    pub tiers: Vec<QuoteTier>,
    pub missing_items: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct QuoteTier {
    pub quantity: u32,
    pub unit_price_cny: f64,
    pub total_cny: f64,
    pub margin_pct: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Exports {
    pub dxf: String,
    pub stl: String,
    pub bom_csv: String,
    pub report_html: String,
    pub busbar_template_html: String,
    pub project_json: String,
}

/// 需求反推候选构型。
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Candidate {
    pub cell_id: String,
    pub cell_name: String,
    pub series: u32,
    pub parallel: u32,
    pub voltage_v: f64,
    pub capacity_ah: f64,
    pub energy_kwh: f64,
    pub cell_count: u32,
    pub estimated_cost_cny: f64,
    pub note: String,
    /// 完整电芯规格（候选可直接落为 DesignInput.cell）。
    #[serde(default)]
    pub cell: CellSpec,
    #[serde(default = "default_one_u32")]
    pub layers: u32,
    #[serde(default = "default_one_u32")]
    pub packs: u32,
    /// 装箱适配说明（reverse 无箱体输入时为待校核说明）。
    #[serde(default)]
    pub fit: String,
}

/// 电流驱动选型（Voltsmith 借鉴：线径/连接器/连接片建议）。
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CurrentSelection {
    pub wire_awg: u32,
    pub connector: String,
    pub strip_advice: String,
    pub anti_spark: bool,
    pub voltage_drop_mv_per_m: f64,
}
