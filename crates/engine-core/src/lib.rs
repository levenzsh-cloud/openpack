//! OpenPack 确定性工程引擎：纯函数、无 IO、无 UI 依赖。
//! 同一份代码编译为 WASM（Web/桌面）与原生库（MCP/服务端），保证三端一致。
use engine_schema::*;
use std::collections::{BTreeMap, BTreeSet};

/// 标准电芯库（示例口径，参数带出处意识：公开规格书典型值，正式库以数据包更新）。
pub fn standard_cells() -> Vec<CellSpec> {
    vec![
        CellSpec {
            id: "32140-lfp-15ah".into(),
            name: "32140 LFP 15Ah".into(),
            chemistry: "LFP".into(),
            form: CellForm::Cylindrical,
            diameter_mm: Some(32.0),
            width_mm: None,
            depth_mm: None,
            height_mm: 140.0,
            capacity_ah: 15.0,
            nominal_voltage_v: 3.2,
            weight_g: 305.0,
            price_cny: 28.0,
            internal_resistance_mohm: 1.2,
            capacitance_f: None,
        },
        CellSpec {
            id: "21700-ncm-5ah".into(),
            name: "21700 NCM 5Ah".into(),
            chemistry: "NCM".into(),
            form: CellForm::Cylindrical,
            diameter_mm: Some(21.0),
            width_mm: None,
            depth_mm: None,
            height_mm: 70.0,
            capacity_ah: 5.0,
            nominal_voltage_v: 3.6,
            weight_g: 68.0,
            price_cny: 12.5,
            internal_resistance_mohm: 12.0,
            capacitance_f: None,
        },
        CellSpec {
            id: "18650-ncm-3.5ah".into(),
            name: "18650 NCM 3.5Ah".into(),
            chemistry: "NCM".into(),
            form: CellForm::Cylindrical,
            diameter_mm: Some(18.0),
            width_mm: None,
            depth_mm: None,
            height_mm: 65.0,
            capacity_ah: 3.5,
            nominal_voltage_v: 3.6,
            weight_g: 47.0,
            price_cny: 8.0,
            internal_resistance_mohm: 18.0,
            capacitance_f: None,
        },
        CellSpec {
            id: "lf280k".into(),
            name: "LF280K 方壳 280Ah".into(),
            chemistry: "LFP".into(),
            form: CellForm::Prismatic,
            diameter_mm: None,
            width_mm: Some(174.0),
            depth_mm: Some(72.0),
            height_mm: 207.0,
            capacity_ah: 280.0,
            nominal_voltage_v: 3.2,
            weight_g: 5420.0,
            price_cny: 520.0,
            internal_resistance_mohm: 0.25,
            capacitance_f: None,
        },
        CellSpec {
            id: "lf105".into(),
            name: "LF105 方壳 105Ah".into(),
            chemistry: "LFP".into(),
            form: CellForm::Prismatic,
            diameter_mm: None,
            width_mm: Some(130.0),
            depth_mm: Some(36.0),
            height_mm: 200.0,
            capacity_ah: 105.0,
            nominal_voltage_v: 3.2,
            weight_g: 1980.0,
            price_cny: 210.0,
            internal_resistance_mohm: 0.4,
            capacitance_f: None,
        },
        // 超容单体预留（V1 电气模型）：3000F / 2.7V 螺栓端子圆柱。
        CellSpec {
            id: "sc-3000f-2.7v".into(),
            name: "超级电容 3000F 2.7V".into(),
            chemistry: "EDLC".into(),
            form: CellForm::Cylindrical,
            diameter_mm: Some(60.0),
            width_mm: None,
            depth_mm: None,
            height_mm: 138.0,
            capacity_ah: 0.0,
            nominal_voltage_v: 2.7,
            weight_g: 510.0,
            price_cny: 95.0,
            internal_resistance_mohm: 0.29,
            capacitance_f: Some(3000.0),
        },
    ]
}

/// 报价红旗：物理极限筛查（未满足需求 #15）。
pub fn cell_red_flags(cell: &CellSpec) -> Vec<String> {
    let mut flags = Vec::new();
    if let Some(d) = cell.diameter_mm {
        if (d - 18.0).abs() < 1.0 && cell.chemistry == "NCM" && cell.capacity_ah > 4.0 {
            flags.push(format!(
                "18650 三元标称 {:.1}Ah 超过物理极限（约 4.0Ah），疑似虚标",
                cell.capacity_ah
            ));
        }
        if (d - 21.0).abs() < 1.0 && cell.capacity_ah > 6.0 {
            flags.push(format!(
                "21700 标称 {:.1}Ah 超过常见上限（约 6.0Ah），需核规格书",
                cell.capacity_ah
            ));
        }
    }
    if cell.capacity_ah > 0.0 {
        let wh = cell.capacity_ah * cell.nominal_voltage_v;
        let yuan_per_wh = cell.price_cny / wh;
        if yuan_per_wh < 0.18 {
            flags.push(format!(
                "单价 {:.2} 元/Wh 明显低于市场区间，疑似 B 品/拆机或虚标",
                yuan_per_wh
            ));
        }
    }
    flags
}

/// 需求反推：目标电压/容量 -> 候选构型（免费入口）。
pub fn reverse(target_voltage_v: f64, target_capacity_ah: f64) -> Vec<Candidate> {
    let mut out = Vec::new();
    for cell in standard_cells() {
        if cell.capacity_ah <= 0.0 {
            continue;
        }
        let series = ((target_voltage_v / cell.nominal_voltage_v).round() as u32).max(1);
        let parallel = ((target_capacity_ah / cell.capacity_ah).ceil() as u32).max(1);
        let count = series * parallel;
        out.push(Candidate {
            cell_id: cell.id.clone(),
            cell_name: cell.name.clone(),
            series,
            parallel,
            voltage_v: round2(series as f64 * cell.nominal_voltage_v),
            capacity_ah: round2(parallel as f64 * cell.capacity_ah),
            energy_kwh: round2(
                series as f64 * cell.nominal_voltage_v * parallel as f64 * cell.capacity_ah
                    / 1000.0,
            ),
            cell_count: count,
            estimated_cost_cny: round2(count as f64 * cell.price_cny * 1.35),
            note: format!("{}S{}P · {} 颗 · 电芯占比约 74%", series, parallel, count),
            cell: cell.clone(),
            layers: 1,
            packs: 1,
            fit: "待箱体校核（reverse 无箱体输入，落方案后看 str-1 余量）".into(),
        });
    }
    out.sort_by(|a, b| {
        a.estimated_cost_cny
            .partial_cmp(&b.estimated_cost_cny)
            .unwrap()
    });
    out
}

/// 电流驱动选型：线径 / 连接器 / 连接片建议（经验口径，界面标注为估算）。
pub fn current_selection(current_a: f64, series: u32) -> CurrentSelection {
    let (awg, connector) = if current_a <= 30.0 {
        (14, "XT60")
    } else if current_a <= 50.0 {
        (12, "XT60")
    } else if current_a <= 75.0 {
        (10, "XT90")
    } else if current_a <= 110.0 {
        (8, "QS8")
    } else if current_a <= 150.0 {
        (6, "AS150")
    } else {
        (4, "螺栓端子 M8")
    };
    let strip_advice = if current_a <= 20.0 {
        "纯镍带可满足，注意逐段校核".to_string()
    } else if current_a <= 60.0 {
        "建议铜镍复合带或加宽镍带，逐段校核温升".to_string()
    } else {
        "建议铜汇流片，镍带在此电流下温升超限".to_string()
    };
    // 铜线每米压降估算：截面积近似 AWG 对照（mm²）
    let area = match awg {
        14 => 2.08,
        12 => 3.31,
        10 => 5.26,
        8 => 8.37,
        6 => 13.3,
        _ => 21.2,
    };
    CurrentSelection {
        wire_awg: awg,
        connector: connector.to_string(),
        strip_advice,
        anti_spark: series >= 8,
        voltage_drop_mv_per_m: round2(current_a * 0.0175 / area * 1000.0),
    }
}

/// 超容可用能量（V1 模型预置公式，算例锁定）：E = ½C(Vmax²−Vmin²)，单位 Wh。
pub fn supercap_usable_wh(capacitance_f: f64, v_max: f64, v_min: f64) -> f64 {
    0.5 * capacitance_f * (v_max * v_max - v_min * v_min) / 3600.0
}

/// 两颗电芯三维中心距（mm），按 index 查找；任一不存在（被删/越界）返回 None。
/// 注：PlacedCell.y_mm 是该层底面高度、无电芯高度参数，故 y 向用 y_mm 差；
/// 同高电芯的中心距与底面距的 y 分量相同，结果即中心距。
pub fn measure_distance_mm(cells: &[PlacedCell], a: u32, b: u32) -> Option<f64> {
    let ca = cells.iter().find(|c| c.index == a)?;
    let cb = cells.iter().find(|c| c.index == b)?;
    let dx = ca.x_mm - cb.x_mm;
    let dy = ca.y_mm - cb.y_mm;
    let dz = ca.z_mm - cb.z_mm;
    Some(round2((dx * dx + dy * dy + dz * dz).sqrt()))
}

/// 块内 index：index = ((pack*layers + layer)*S + series)*P + parallel。
fn cell_index(
    pack: u32,
    layer: u32,
    series: u32,
    parallel: u32,
    layers: u32,
    s: u32,
    p: u32,
) -> u32 {
    ((pack * layers + layer) * s + series) * p + parallel
}

/// 主入口：结构化需求 -> 完整方案（排布/走线/校核/BOM/报价/导出）。
/// 排布口径：单层单包网格由 S/P 与 flow 决定（不再 BestFit 枚举行列），
/// x/z 以包体中心为原点（多包整体居中），y_mm 为该层底面高度。
pub fn design(input: &DesignInput) -> DesignOutput {
    let cell = &input.cell;
    let s = input.series.max(1);
    let p = input.parallel.max(1);
    let layers = input.layers.max(1);
    let packs = input.packs.max(1);
    let total = s * p * layers * packs;
    let excluded: BTreeSet<u32> = input
        .excluded_cells
        .iter()
        .copied()
        .filter(|&i| i < total)
        .collect();
    let present_count = total - excluded.len() as u32;
    let fw = cell.footprint_w();
    let fd = cell.footprint_d();
    let gap = input.cell_gap_mm.max(0.0);
    let staggered =
        input.arrangement == Arrangement::Staggered && cell.form == CellForm::Cylindrical;
    let pitch_x = fw + gap;
    let pitch_z = if staggered {
        (fd + gap) * 0.866_025_4 // 蜂窝错排排距 √3/2
    } else {
        fd + gap
    };
    // row-first：并联沿 X（cols=P）、串组沿 Z（rows=S）；col-first 转置。
    let (cols, rows) = match input.flow {
        Flow::RowFirst => (p, s),
        Flow::ColFirst => (s, p),
    };
    let stagger_max = if staggered && rows > 1 {
        pitch_x / 2.0
    } else {
        0.0
    };
    let single_w = fw + (cols - 1) as f64 * pitch_x + stagger_max;
    let single_d = fd + (rows - 1) as f64 * pitch_z;
    let wrap_total = input.wrap.total_mm();
    let pack_w = single_w * packs as f64 + (packs - 1) as f64 * 20.0 + 2.0 * wrap_total;
    let pack_d = single_d + 2.0 * wrap_total;
    let pack_h = layers as f64 * cell.height_mm
        + (layers - 1) as f64 * 14.0
        + if input.bracket.enabled {
            input.bracket.height_mm
        } else {
            0.0
        }
        + 18.0
        + wrap_total;

    let labels = assign_labels(input, total);
    let (mirror_x, mirror_z) = match input.start_corner {
        StartCorner::BackLeft => (1.0, 1.0),
        StartCorner::BackRight => (-1.0, 1.0),
        StartCorner::FrontLeft => (1.0, -1.0),
        StartCorner::FrontRight => (-1.0, -1.0),
    };
    let mut cells = Vec::with_capacity(present_count as usize);
    for pack in 0..packs {
        for layer in 0..layers {
            for series_index in 0..s {
                for parallel_index in 0..p {
                    let index = cell_index(pack, layer, series_index, parallel_index, layers, s, p);
                    if excluded.contains(&index) {
                        continue;
                    }
                    let (col, row) = match input.flow {
                        Flow::RowFirst => (parallel_index, series_index),
                        Flow::ColFirst => (series_index, parallel_index),
                    };
                    let stagger_offset = if staggered && row % 2 == 1 {
                        pitch_x / 2.0
                    } else {
                        0.0
                    };
                    // 单包内居中（含错排偏移），再加多包整体居中的包偏移，最后按起始角镜像。
                    let x_single = col as f64 * pitch_x + stagger_offset
                        - ((cols - 1) as f64 * pitch_x + stagger_max) / 2.0;
                    let pack_offset = (pack as f64 - (packs - 1) as f64 / 2.0) * (single_w + 20.0);
                    let z_single = row as f64 * pitch_z - (rows - 1) as f64 * pitch_z / 2.0;
                    let off = input
                        .layer_offsets
                        .get(layer as usize)
                        .copied()
                        .unwrap_or_default();
                    let cell_off = input
                        .cell_offsets
                        .get(&index.to_string())
                        .copied()
                        .unwrap_or_default();
                    let base_polarity = if input.terminal_same_side || series_index % 2 == 0 {
                        1
                    } else {
                        -1
                    };
                    cells.push(PlacedCell {
                        index,
                        series_index,
                        parallel_index,
                        x_mm: round2(
                            mirror_x * (x_single + pack_offset) + off.x_mm + cell_off.x_mm,
                        ),
                        z_mm: round2(mirror_z * z_single + off.z_mm + cell_off.z_mm),
                        y_mm: round2(layer as f64 * (cell.height_mm + 14.0)),
                        polarity: if input.flipped_cells.contains(&index) {
                            -base_polarity
                        } else {
                            base_polarity
                        },
                        layer_index: layer,
                        pack_index: pack,
                        label: labels[index as usize],
                    });
                }
            }
        }
    }

    let (off_min_x, off_max_x, off_min_z, off_max_z) = (0..layers).fold(
        (0.0f64, 0.0f64, 0.0f64, 0.0f64),
        |(mnx, mxx, mnz, mxz), l| {
            let o = input
                .layer_offsets
                .get(l as usize)
                .copied()
                .unwrap_or_default();
            (
                mnx.min(o.x_mm),
                mxx.max(o.x_mm),
                mnz.min(o.z_mm),
                mxz.max(o.z_mm),
            )
        },
    );
    // 箱体约束：三项尺寸均 >0 才校验，任一填 0 关闭（余量记大值通过）
    let enc_on = input.enclosure.inner_width_mm > 0.0
        && input.enclosure.inner_depth_mm > 0.0
        && input.enclosure.inner_height_mm > 0.0;
    let margins = if enc_on {
        Margins {
            left: round2((input.enclosure.inner_width_mm - pack_w) / 2.0 + off_min_x),
            right: round2((input.enclosure.inner_width_mm - pack_w) / 2.0 - off_max_x),
            front: round2((input.enclosure.inner_depth_mm - pack_d) / 2.0 - off_max_z),
            back: round2((input.enclosure.inner_depth_mm - pack_d) / 2.0 + off_min_z),
            top: round2(input.enclosure.inner_height_mm - pack_h),
            bottom: 0.0,
        }
    } else {
        Margins {
            left: 999.0,
            right: 999.0,
            front: 999.0,
            back: 999.0,
            top: 999.0,
            bottom: 0.0,
        }
    };

    // 走线与逐段校核
    let segments = build_segments(input, &cells);
    let leads: Vec<BalanceLead> = (0..=s)
        .map(|pin| BalanceLead {
            pin,
            label: format!("B{}", pin),
            cell_index: if pin == 0 { 0 } else { pin * p - 1 },
            expected_voltage_v: round2(pin as f64 * cell.nominal_voltage_v),
        })
        .collect();

    let voltage = s as f64 * cell.nominal_voltage_v;
    // 层间/包间并联：电压不变，容量 ×layers×packs。
    let capacity = p as f64 * cell.capacity_ah * layers as f64 * packs as f64;
    let energy = voltage * capacity / 1000.0;

    let (bom, cost) = build_bom(input, total, present_count, &segments);
    let unit_price = cost * 1.28; // 默认毛利口径，商家版可调
    let quote = Quote {
        tiers: [10u32, 50, 100]
            .iter()
            .map(|&q| {
                let discount = match q {
                    10 => 1.0,
                    50 => 0.94,
                    _ => 0.89,
                };
                let unit = unit_price * discount;
                QuoteTier {
                    quantity: q,
                    unit_price_cny: round2(unit),
                    total_cny: round2(unit * q as f64),
                    margin_pct: round2((unit - cost) / unit * 100.0),
                }
            })
            .collect(),
        missing_items: vec![
            "模具/NRE（未确认）".into(),
            "认证费用（未确认）".into(),
            "危包包装与运费（未确认）".into(),
            "质保金（未确认）".into(),
        ],
    };

    let checks = build_checks(input, &cells, &margins, &segments, (pack_w, pack_d, pack_h));
    let ok = checks.iter().all(|c| c.status != CheckStatus::Fail);
    let weight = (present_count as f64 * cell.weight_g
        + bom
            .iter()
            .map(|b| {
                if b.name.contains("箱体") {
                    6500.0
                } else {
                    0.0
                }
            })
            .sum::<f64>())
        / 1000.0;

    let metrics = Metrics {
        cell_count: present_count,
        voltage_v: round2(voltage),
        capacity_ah: round2(capacity),
        energy_kwh: round2(energy),
        pack_width_mm: round2(pack_w),
        pack_depth_mm: round2(pack_d),
        pack_height_mm: round2(pack_h),
        weight_kg: round2(weight),
        cost_cny: round2(cost),
        unit_price_cny: round2(unit_price),
        rows,
        cols,
        layers,
        packs,
    };

    let wiring_svg = wiring_svg(input, &cells, &segments, capacity);
    let exports = Exports {
        dxf: enclosure_dxf(input, pack_w, pack_d),
        stl: bracket_stl(input, &cells),
        bom_csv: bom_csv(&bom),
        report_html: report_html(input, &metrics, &checks, &bom),
        busbar_template_html: busbar_template_html(input, &segments),
        project_json: serde_json::to_string_pretty(input).unwrap_or_default(),
    };

    DesignOutput {
        schema_version: SCHEMA_VERSION,
        engine_version: ENGINE_VERSION.to_string(),
        ok,
        cells,
        metrics,
        margins_mm: margins,
        busbar_segments: segments,
        balance_leads: leads,
        checks,
        bom,
        quote,
        wiring_svg,
        exports,
    }
}

/// 编号分配：按 index 顺序，期望号 = customNumbers 锁定值或 index+1；
/// 期望号已被占用时顺延到下一个未用号。被删电芯同样占号（编号身份稳定）。
fn assign_labels(input: &DesignInput, total: u32) -> Vec<u32> {
    let custom: BTreeMap<u32, u32> = input
        .custom_numbers
        .iter()
        .filter_map(|(k, &v)| k.parse::<u32>().ok().map(|idx| (idx, v)))
        .collect();
    let mut used: BTreeSet<u32> = BTreeSet::new();
    let mut labels = Vec::with_capacity(total as usize);
    for i in 0..total {
        let mut want = custom.get(&i).copied().unwrap_or(i + 1);
        while used.contains(&want) {
            want += 1;
        }
        used.insert(want);
        labels.push(want);
    }
    labels
}

/// 走线：每层每包一个 S×P 块，块内并联/串联/总正总负；
/// id 与 UI 对齐（par-{series}-{k} / ser-{series} / main-positive / main-negative /
/// manual-{n}），多层多包时加后缀 -L{layer}P{pack}（单层单包不加）。
/// 被删电芯相关的段跳过，removedSegmentIds 过滤，manualLinks 追加（全电流）。
fn build_segments(input: &DesignInput, cells: &[PlacedCell]) -> Vec<BusbarSegment> {
    let s = input.series.max(1);
    let p = input.parallel.max(1);
    let layers = input.layers.max(1);
    let packs = input.packs.max(1);
    let blocks = (layers * packs) as f64;
    let by_index: BTreeMap<u32, &PlacedCell> = cells.iter().map(|c| (c.index, c)).collect();
    let mut segs: Vec<BusbarSegment> = Vec::new();

    // 单段构造：端点缺失（被删/越界）则跳过。length_override 用于总正总负引出段。
    let push = |id: String,
                from: u32,
                to: u32,
                kind: SegmentKind,
                current: f64,
                length_override: Option<f64>,
                waypoints: &[Waypoint],
                dims: Option<(Option<f64>, Option<f64>)>,
                segs: &mut Vec<BusbarSegment>| {
        let (Some(a), Some(b)) = (by_index.get(&from), by_index.get(&to)) else {
            return;
        };
        let length = length_override.unwrap_or_else(|| {
            if waypoints.is_empty() {
                ((a.x_mm - b.x_mm).powi(2) + (a.y_mm - b.y_mm).powi(2) + (a.z_mm - b.z_mm).powi(2))
                    .sqrt()
                    .max(18.0)
            } else {
                // 手绘折线：端子 -> 拐点... -> 端子，3D 累加（跨层斜拉计入高差）
                let mid_y = (a.y_mm + b.y_mm) / 2.0;
                let mut pts = vec![(a.x_mm, a.y_mm, a.z_mm)];
                pts.extend(
                    waypoints
                        .iter()
                        .map(|w| (w.x_mm, w.y_mm.unwrap_or(mid_y), w.z_mm)),
                );
                pts.push((b.x_mm, b.y_mm, b.z_mm));
                pts.windows(2)
                    .map(|w| {
                        ((w[1].0 - w[0].0).powi(2)
                            + (w[1].1 - w[0].1).powi(2)
                            + (w[1].2 - w[0].2).powi(2))
                        .sqrt()
                    })
                    .sum::<f64>()
                    .max(18.0)
            }
        });
        let ov = input
            .segment_overrides
            .get(&id)
            .copied()
            .unwrap_or_default();
        let material = ov.material.unwrap_or(input.busbar.material);
        let seg_w = ov
            .width_mm
            .or_else(|| dims.and_then(|d| d.0))
            .unwrap_or(input.busbar.width_mm)
            .max(1.0);
        let seg_t = ov
            .thickness_mm
            .or_else(|| dims.and_then(|d| d.1))
            .unwrap_or(input.busbar.thickness_mm)
            .max(0.05);
        let area = (seg_w * seg_t).max(0.01);
        let resistance = material.resistivity() * (length / 1000.0) / area; // Ω
        let drop_mv = current * resistance * 1000.0;
        // 温升工程估算：功率密度经验式，口径透明，界面标注估算
        let power_w = current * current * resistance;
        let rise = power_w * 28.0 / seg_w;
        let status = if rise > 45.0 || drop_mv > 120.0 {
            CheckStatus::Fail
        } else if rise > 28.0 || drop_mv > 60.0 {
            CheckStatus::Warn
        } else {
            CheckStatus::Pass
        };
        segs.push(BusbarSegment {
            waypoints: waypoints.to_vec(),
            id,
            from_cell: from,
            to_cell: to,
            kind,
            length_mm: round2(length),
            current_a: round2(current),
            voltage_drop_mv: round2(drop_mv),
            temperature_rise_c: round2(rise),
            status,
        });
    };

    for pack in 0..packs {
        for layer in 0..layers {
            let suffix = if layers * packs > 1 {
                format!("-L{}P{}", layer, pack)
            } else {
                String::new()
            };
            let idx = |series: u32, parallel: u32| {
                cell_index(pack, layer, series, parallel, layers, s, p)
            };
            // 并联组内连接：par-{series}-{k} 连接 parallel k 与 k+1，电流均分。
            for g in 0..s {
                for k in 0..p.saturating_sub(1) {
                    push(
                        format!("par-{}-{}{}", g, k, suffix),
                        idx(g, k),
                        idx(g, k + 1),
                        SegmentKind::Parallel,
                        input.load_current_a / (p as f64 * blocks),
                        None,
                        &[],
                        None,
                        &mut segs,
                    );
                }
            }
            // 串联桥：ser-{series} 连接串组 series 与 series+1，落点蛇形同侧端，全电流/块数。
            for g in 0..s.saturating_sub(1) {
                let end = if g % 2 == 0 { p - 1 } else { 0 };
                push(
                    format!("ser-{}{}", g, suffix),
                    idx(g, end),
                    idx(g + 1, end),
                    SegmentKind::Series,
                    input.load_current_a / blocks,
                    None,
                    &[],
                    None,
                    &mut segs,
                );
            }
            // 总正 / 总负引出：默认落点与 UI 一致（总正 = 末串组首颗，总负 = 首颗）；
            // wiring 指定落点时，指定电芯所在块的该段 from/to 改为指定电芯。
            let main_cell = |specified: Option<u32>, default: u32| -> u32 {
                match specified {
                    Some(c)
                        if by_index.get(&c).is_some_and(|cell| {
                            cell.layer_index == layer && cell.pack_index == pack
                        }) =>
                    {
                        c
                    }
                    _ => default,
                }
            };
            let pos = main_cell(input.wiring.main_positive_cell, idx(s - 1, 0));
            let neg = main_cell(input.wiring.main_negative_cell, idx(0, 0));
            push(
                format!("main-positive{}", suffix),
                pos,
                pos,
                SegmentKind::MainPositive,
                input.load_current_a / blocks,
                Some(90.0),
                &[],
                None,
                &mut segs,
            );
            push(
                format!("main-negative{}", suffix),
                neg,
                neg,
                SegmentKind::MainNegative,
                input.load_current_a / blocks,
                Some(90.0),
                &[],
                None,
                &mut segs,
            );
        }
    }
    // 手工连接：manual-{n}（n 从 0），kind=series，全电流。
    for (n, link) in input.wiring.manual_links.iter().enumerate() {
        push(
            format!("manual-{}", n),
            link.from_cell,
            link.to_cell,
            SegmentKind::Series,
            input.load_current_a,
            None,
            &link.waypoints,
            Some((link.width_mm, link.thickness_mm)),
            &mut segs,
        );
    }
    let removed: BTreeSet<&str> = input
        .wiring
        .removed_segment_ids
        .iter()
        .map(|x| x.as_str())
        .collect();
    segs.retain(|seg| !removed.contains(seg.id.as_str()));
    segs
}

/// BOM：电芯按现存数（总数-删除数），支架按总数；
/// 层间隔板（layers>1）、包间连接线（packs>1）、元器件逐件、开孔加工、包覆三层规格。
fn build_bom(
    input: &DesignInput,
    total: u32,
    present_count: u32,
    segments: &[BusbarSegment],
) -> (Vec<BomLine>, f64) {
    let cell = &input.cell;
    let layers = input.layers.max(1);
    let packs = input.packs.max(1);
    let mut bom = Vec::new();
    let mut line =
        |name: &str, spec: String, qty: f64, unit: &str, price: f64, source: BomSource| {
            bom.push(BomLine {
                name: name.into(),
                spec,
                quantity: round2(qty),
                unit: unit.into(),
                unit_price_cny: round2(price),
                amount_cny: round2(qty * price),
                source,
            });
        };
    line(
        "电芯",
        format!("{} {}Ah", cell.name, cell.capacity_ah),
        present_count as f64,
        "颗",
        cell.price_cny,
        BomSource::Purchase,
    );
    if input.bracket.enabled {
        line(
            "电芯支架",
            format!(
                "壁厚{}mm 高{}mm 孔底唇边",
                input.bracket.wall_mm, input.bracket.height_mm
            ),
            total as f64,
            "位",
            input.bracket.price_per_cell_cny,
            BomSource::Owned,
        );
    }
    // 逐段计重：单片覆盖/手绘宽厚/材质各自生效（手绘条带与自动走线同等进 BOM）
    let busbar_kg: f64 = segments
        .iter()
        .map(|seg| {
            let ov = input
                .segment_overrides
                .get(&seg.id)
                .copied()
                .unwrap_or_default();
            let link = seg
                .id
                .strip_prefix("manual-")
                .and_then(|n| n.parse::<usize>().ok())
                .and_then(|n| input.wiring.manual_links.get(n));
            let w = ov
                .width_mm
                .or_else(|| link.and_then(|l| l.width_mm))
                .unwrap_or(input.busbar.width_mm);
            let t = ov
                .thickness_mm
                .or_else(|| link.and_then(|l| l.thickness_mm))
                .unwrap_or(input.busbar.thickness_mm);
            let density = ov.material.unwrap_or(input.busbar.material).density_g_cm3();
            seg.length_mm * w * t * density / 1_000_000.0
        })
        .sum::<f64>();
    line(
        "汇流片",
        format!(
            "{} {}×{}mm",
            input.busbar.material.label(),
            input.busbar.width_mm,
            input.busbar.thickness_mm
        ),
        round2(busbar_kg),
        "kg",
        input.busbar.material.price_per_kg_cny(),
        BomSource::Owned,
    );
    line(
        "保护板 BMS",
        format!(
            "{}S {}A 均衡（{}层×{}包并联）",
            input.series,
            input.load_current_a.ceil(),
            layers,
            packs
        ),
        1.0,
        "块",
        180.0 + input.series as f64 * 6.0,
        BomSource::Purchase,
    );
    line(
        "采样线束",
        format!("B0–B{} AWG24 含15%余量", input.series),
        1.0,
        "套",
        22.0,
        BomSource::Purchase,
    );
    line(
        "箱体钣金",
        format!(
            "{}×{}×{}mm 板厚{}mm 展开DXF",
            input.enclosure.inner_width_mm,
            input.enclosure.inner_depth_mm,
            input.enclosure.inner_height_mm,
            input.enclosure.plate_thickness_mm
        ),
        1.0,
        "套",
        260.0,
        BomSource::Purchase,
    );
    if layers > 1 {
        line(
            "层间隔板",
            format!("环氧板隔层 {}层叠装", layers),
            ((layers - 1) * packs) as f64,
            "张",
            28.0,
            BomSource::Owned,
        );
    }
    if packs > 1 {
        line(
            "包间连接线",
            format!("{}包并联主回路连接", packs),
            (packs - 1) as f64,
            "套",
            45.0,
            BomSource::Owned,
        );
    }
    for comp in &input.components {
        let name = if comp.label.is_empty() {
            comp.kind.as_str()
        } else {
            comp.label.as_str()
        };
        line(
            name,
            format!(
                "{} {}面 {:.0}×{:.0}×{:.0}mm",
                comp.kind, comp.face, comp.width_mm, comp.height_mm, comp.depth_mm
            ),
            1.0,
            "件",
            comp.price_cny,
            BomSource::Purchase,
        );
    }
    if !input.cutouts.is_empty() {
        line(
            "面板开孔加工",
            format!(
                "{}处（{}）",
                input.cutouts.len(),
                input
                    .cutouts
                    .iter()
                    .map(|c| format!("{}:{}", c.face, c.shape))
                    .collect::<Vec<_>>()
                    .join("、")
            ),
            input.cutouts.len() as f64,
            "处",
            8.0,
            BomSource::Owned,
        );
    }
    let wrap_spec = if input.wrap.enabled {
        format!(
            "包覆三层：环氧板{}mm/泡棉{}mm/外壳{}mm；绝缘纸/云母垫/M3铜柱/紧固件",
            input.wrap.epoxy_mm, input.wrap.foam_mm, input.wrap.shell_mm
        )
    } else {
        "包覆关闭；绝缘纸/云母垫/M3铜柱/紧固件".into()
    };
    line("辅料", wrap_spec, 1.0, "套", 68.0, BomSource::Owned);
    line(
        "装配人工",
        "排布/点焊/接线/测试".into(),
        1.0,
        "台",
        120.0,
        BomSource::Owned,
    );
    let cost = bom.iter().map(|b| b.amount_cny).sum();
    (bom, cost)
}

fn mk_check(
    id: &str,
    category: CheckCategory,
    status: CheckStatus,
    title: &str,
    detail: String,
    fix: Option<String>,
) -> Check {
    Check {
        id: id.into(),
        category,
        status,
        title: title.into(),
        detail,
        fix,
    }
}

/// 面尺寸（宽×高，mm）：front/back = W×H，left/right = D×H，top/bottom = W×D。
/// u/v 为相对面中心的偏移；未知面返回 None。
fn face_dims(input: &DesignInput, face: &str) -> Option<(f64, f64)> {
    let e = &input.enclosure;
    match face {
        "front" | "back" => Some((e.inner_width_mm, e.inner_height_mm)),
        "left" | "right" => Some((e.inner_depth_mm, e.inner_height_mm)),
        "top" | "bottom" => Some((e.inner_width_mm, e.inner_depth_mm)),
        _ => None,
    }
}

/// 校核清单：id 与 UI 对齐并扩充（asm/str/ele/wir/drw 共 14 项，顺序固定）。
fn build_checks(
    input: &DesignInput,
    cells: &[PlacedCell],
    margins: &Margins,
    segments: &[BusbarSegment],
    pack: (f64, f64, f64),
) -> Vec<Check> {
    let (pack_w, pack_d, pack_h) = pack;
    let s = input.series.max(1);
    let p = input.parallel.max(1);
    let layers = input.layers.max(1);
    let packs = input.packs.max(1);
    let total = s * p * layers * packs;
    let excluded: BTreeSet<u32> = input
        .excluded_cells
        .iter()
        .copied()
        .filter(|&i| i < total)
        .collect();
    let present: BTreeSet<u32> = cells.iter().map(|c| c.index).collect();
    let voltage = s as f64 * input.cell.nominal_voltage_v;
    let capacity = p as f64 * input.cell.capacity_ah * layers as f64 * packs as f64;
    let min_margin = [margins.left, margins.right, margins.front, margins.back]
        .iter()
        .cloned()
        .fold(f64::INFINITY, f64::min);
    let mut checks = Vec::new();

    // asm-1 支架定位
    checks.push(mk_check(
        "asm-1",
        CheckCategory::Assembly,
        if input.bracket.enabled {
            CheckStatus::Pass
        } else {
            CheckStatus::Warn
        },
        "支架定位",
        if input.bracket.enabled {
            format!(
                "支架壁厚 {}mm 高 {}mm，{} 颗电芯逐颗定位（{}层×{}包）",
                input.bracket.wall_mm,
                input.bracket.height_mm,
                cells.len(),
                layers,
                packs
            )
        } else {
            "未启用支架，电芯靠胶固定，装配一致性差".into()
        },
        if input.bracket.enabled {
            None
        } else {
            Some("启用支架".into())
        },
    ));

    // asm-2 极性/编号
    let invalid_custom = input
        .custom_numbers
        .keys()
        .filter(|k| k.parse::<u32>().map(|i| i >= total).unwrap_or(true))
        .count();
    let unique_labels: BTreeSet<u32> = cells.iter().map(|c| c.label).collect();
    checks.push(mk_check(
        "asm-2",
        CheckCategory::Assembly,
        if invalid_custom > 0 || unique_labels.len() != cells.len() {
            CheckStatus::Warn
        } else {
            CheckStatus::Pass
        },
        "极性/编号",
        format!(
            "{}；编号 {} 个唯一{}，起始角 {}，走向 {}{}",
            if input.terminal_same_side {
                "全部极性同侧（+ 朝上）"
            } else {
                "串组极性蛇形交替"
            },
            unique_labels.len(),
            if input.custom_numbers.is_empty() {
                String::new()
            } else {
                format!("（含 {} 个锁定编号，冲突顺延）", input.custom_numbers.len())
            },
            match input.start_corner {
                StartCorner::BackLeft => "back-left",
                StartCorner::BackRight => "back-right",
                StartCorner::FrontLeft => "front-left",
                StartCorner::FrontRight => "front-right",
            },
            match input.flow {
                Flow::RowFirst => "row-first",
                Flow::ColFirst => "col-first",
            },
            if invalid_custom > 0 {
                format!("；{} 个锁定编号 index 无效已忽略", invalid_custom)
            } else {
                String::new()
            }
        ),
        if invalid_custom > 0 {
            Some("修正 customNumbers 的 cell index".into())
        } else {
            None
        },
    ));

    // str-1 箱体余量
    let fit_fail = min_margin < 0.0 || margins.top < 0.0;
    checks.push(mk_check(
        "str-1",
        CheckCategory::Structure,
        if fit_fail {
            CheckStatus::Fail
        } else if min_margin < 3.0 {
            CheckStatus::Warn
        } else {
            CheckStatus::Pass
        },
        "箱体余量",
        format!(
            "左右 {:.1}mm / 前后 {:.1}mm / 顶部 {:.1}mm，包体 {:.0}×{:.0}×{:.0}mm{}",
            margins.left,
            margins.front,
            margins.top,
            pack_w,
            pack_d,
            pack_h,
            if fit_fail {
                "，超出箱体内腔"
            } else {
                ""
            }
        ),
        if fit_fail {
            Some("减小串并/层包数或扩箱".into())
        } else {
            None
        },
    ));

    // str-2 盖得上盖/膨胀
    let swell = if input.cell.form == CellForm::Prismatic {
        input.cell.footprint_d() * 0.03 * p as f64
    } else {
        0.5
    };
    checks.push(mk_check(
        "str-2",
        CheckCategory::Structure,
        if margins.top < 0.0 {
            CheckStatus::Fail
        } else if margins.top < 8.0 || min_margin < swell {
            CheckStatus::Warn
        } else {
            CheckStatus::Pass
        },
        "盖得上盖/膨胀",
        format!(
            "顶部余量 {:.1}mm，包高 {:.0}mm，膨胀预留需求约 {:.1}mm（估算口径）",
            margins.top, pack_h, swell
        ),
        if margins.top < 8.0 {
            Some("降低层数/支架高或加高箱体，增加泡棉压缩量".into())
        } else {
            None
        },
    ));

    // str-3 干涉：电芯越界/重叠、元器件越界与包体干涉、开孔越界
    let mut issues: Vec<String> = Vec::new();
    let fw = input.cell.footprint_w();
    let fd = input.cell.footprint_d();
    let out_cells = cells
        .iter()
        .filter(|c| {
            c.x_mm.abs() + fw / 2.0 > input.enclosure.inner_width_mm / 2.0 + 0.01
                || c.z_mm.abs() + fd / 2.0 > input.enclosure.inner_depth_mm / 2.0 + 0.01
                || c.y_mm + input.cell.height_mm > input.enclosure.inner_height_mm + 0.01
        })
        .count();
    if out_cells > 0 {
        issues.push(format!("{} 颗电芯超出箱体内腔", out_cells));
    }
    // 重叠：按 x 排序扫掠，只比 x 距离小于占地宽的同层电芯对。
    let mut sorted: Vec<&PlacedCell> = cells.iter().collect();
    sorted.sort_by(|a, b| {
        a.x_mm
            .partial_cmp(&b.x_mm)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    let mut overlap_pairs = 0usize;
    for i in 0..sorted.len() {
        for j in (i + 1)..sorted.len() {
            let dx = sorted[j].x_mm - sorted[i].x_mm;
            if dx >= fw - 0.01 {
                break;
            }
            if (sorted[j].y_mm - sorted[i].y_mm).abs() >= input.cell.height_mm {
                continue;
            }
            let dz = (sorted[j].z_mm - sorted[i].z_mm).abs();
            let overlap = if input.cell.form == CellForm::Cylindrical {
                (dx * dx + dz * dz).sqrt() < fw - 0.01
            } else {
                dz < fd - 0.01
            };
            if overlap {
                overlap_pairs += 1;
            }
        }
    }
    if overlap_pairs > 0 {
        issues.push(format!("{} 对电芯重叠", overlap_pairs));
    }
    for comp in &input.components {
        let name = if comp.label.is_empty() {
            comp.kind.as_str()
        } else {
            comp.label.as_str()
        };
        match face_dims(input, &comp.face) {
            None => issues.push(format!("元器件 {} 面 '{}' 无效", name, comp.face)),
            Some((face_w, face_h)) => {
                let (cw2, ch2) = if (comp.rotation_deg / 90.0).round() as i64 % 2 != 0 {
                    (comp.height_mm, comp.width_mm)
                } else {
                    (comp.width_mm, comp.height_mm)
                };
                if comp.u_mm.abs() + cw2 / 2.0 > face_w / 2.0 + 0.01
                    || comp.v_mm.abs() + ch2 / 2.0 > face_h / 2.0 + 0.01
                {
                    issues.push(format!("元器件 {} 在 {} 面越界", name, comp.face));
                }
                // 干涉：深度向内伸入超过该面余量，且投影与包体相交。
                let face_margin = match comp.face.as_str() {
                    "front" => margins.front,
                    "back" => margins.back,
                    "left" => margins.left,
                    "right" => margins.right,
                    "top" => margins.top,
                    _ => margins.bottom,
                };
                let overlap_u = |half: f64| comp.u_mm.abs() < half + comp.width_mm / 2.0;
                let y_center = input.enclosure.inner_height_mm / 2.0 + comp.v_mm;
                let overlap_y = y_center + comp.height_mm / 2.0 > 0.0
                    && y_center - comp.height_mm / 2.0 < pack_h;
                let projection_overlaps = match comp.face.as_str() {
                    "front" | "back" => overlap_u(pack_w / 2.0) && overlap_y,
                    "left" | "right" => overlap_u(pack_d / 2.0) && overlap_y,
                    _ => {
                        overlap_u(pack_w / 2.0)
                            && comp.v_mm.abs() < pack_d / 2.0 + comp.height_mm / 2.0
                    }
                };
                if projection_overlaps && comp.depth_mm > face_margin + 0.01 {
                    issues.push(format!(
                        "元器件 {} 与电芯包干涉（深 {:.0}mm > {} 面余量 {:.1}mm）",
                        name, comp.depth_mm, comp.face, face_margin
                    ));
                }
            }
        }
    }
    for cut in &input.cutouts {
        match face_dims(input, &cut.face) {
            None => issues.push(format!("开孔 {} 面 '{}' 无效", cut.id, cut.face)),
            Some((face_w, face_h)) => {
                let (half_u, half_v) = if cut.points.is_empty() {
                    (cut.width_mm / 2.0, cut.height_mm / 2.0)
                } else {
                    (
                        cut.points
                            .iter()
                            .map(|pt| pt.x_mm.abs())
                            .fold(0.0, f64::max),
                        cut.points
                            .iter()
                            .map(|pt| pt.z_mm.abs())
                            .fold(0.0, f64::max),
                    )
                };
                if cut.u_mm.abs() + half_u > face_w / 2.0 + 0.01
                    || cut.v_mm.abs() + half_v > face_h / 2.0 + 0.01
                {
                    issues.push(format!("开孔 {} 在 {} 面越界", cut.id, cut.face));
                }
            }
        }
    }
    checks.push(mk_check(
        "str-3",
        CheckCategory::Structure,
        if issues.is_empty() {
            CheckStatus::Pass
        } else {
            CheckStatus::Fail
        },
        "干涉",
        if issues.is_empty() {
            format!(
                "电芯无越界/重叠，{} 件元器件、{} 处开孔均在面内且不干涉包体",
                input.components.len(),
                input.cutouts.len()
            )
        } else {
            issues.join("；")
        },
        if issues.is_empty() {
            None
        } else {
            Some("调整元器件/开孔位置尺寸或扩箱".into())
        },
    ));

    // ele-1 电压匹配
    let voltage_ok = input.target_voltage_v > 0.0
        && (voltage - input.target_voltage_v).abs() / input.target_voltage_v < 0.15;
    checks.push(mk_check(
        "ele-1",
        CheckCategory::Electrical,
        if voltage_ok {
            CheckStatus::Pass
        } else {
            CheckStatus::Warn
        },
        "电压匹配",
        format!(
            "标称 {:.1}V（{}S）vs 目标 {:.1}V",
            voltage, s, input.target_voltage_v
        ),
        if voltage_ok {
            None
        } else {
            Some("调整串数 S".into())
        },
    ));

    // ele-2 容量匹配（含电芯报价红旗）
    let flags = cell_red_flags(&input.cell);
    let capacity_ok = capacity >= input.target_capacity_ah * 0.95;
    checks.push(mk_check(
        "ele-2",
        CheckCategory::Electrical,
        if capacity_ok && flags.is_empty() {
            CheckStatus::Pass
        } else {
            CheckStatus::Warn
        },
        "容量匹配",
        format!(
            "{:.0}Ah（{}P×{}层×{}包）vs 目标 {:.0}Ah{}",
            capacity,
            p,
            layers,
            packs,
            input.target_capacity_ah,
            if flags.is_empty() {
                String::new()
            } else {
                format!("；红旗：{}", flags.join("；"))
            }
        ),
        if capacity_ok && flags.is_empty() {
            None
        } else {
            Some("调整并数/层包数，红旗需核规格书与来料实测".into())
        },
    ));

    // ele-3 汇流片载流
    let worst = segments.iter().max_by(|a, b| {
        a.temperature_rise_c
            .partial_cmp(&b.temperature_rise_c)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    checks.push(match worst {
        Some(w) => mk_check(
            "ele-3",
            CheckCategory::Electrical,
            w.status,
            "汇流片载流",
            format!(
                "最热段 {}：{:.0}A 压降 {:.0}mV 温升约 {:.0}°C（{} {}×{}mm，共 {} 段）",
                w.id,
                w.current_a,
                w.voltage_drop_mv,
                w.temperature_rise_c,
                input.busbar.material.label(),
                input.busbar.width_mm,
                input.busbar.thickness_mm,
                segments.len()
            ),
            if w.status == CheckStatus::Pass {
                None
            } else {
                Some("加宽/加厚汇流片或换铜材质".into())
            },
        ),
        None => mk_check(
            "ele-3",
            CheckCategory::Electrical,
            CheckStatus::Fail,
            "汇流片载流",
            "无任何汇流片段（电芯被删或连接片全被移除）".into(),
            Some("恢复电芯与连接片".into()),
        ),
    });

    // ele-4 BMS 匹配
    checks.push(mk_check(
        "ele-4",
        CheckCategory::Electrical,
        CheckStatus::Pass,
        "BMS匹配",
        format!(
            "{}S {:.0}A 均衡，{}层×{}包并联共用主回路校核",
            s, input.load_current_a, layers, packs
        ),
        None,
    ));

    // wir-1 采样线序
    let missing_leads = (0..=s)
        .filter(|&pin| {
            let idx = if pin == 0 { 0 } else { pin * p - 1 };
            !present.contains(&idx)
        })
        .count();
    checks.push(mk_check(
        "wir-1",
        CheckCategory::Wiring,
        if missing_leads > 0 {
            CheckStatus::Fail
        } else {
            CheckStatus::Pass
        },
        "采样线序",
        format!(
            "B0–B{} 共 {} 根，逐 pin 应测电压见 pinout 表{}",
            s,
            s + 1,
            if missing_leads > 0 {
                format!("；{} 根采样落点电芯被删", missing_leads)
            } else {
                "，插头前万用表逐个核对".into()
            }
        ),
        if missing_leads > 0 {
            Some("恢复采样落点电芯或改采样点".into())
        } else {
            None
        },
    ));

    // wir-2 总正总负位置
    let main_pos_count = segments
        .iter()
        .filter(|x| x.kind == SegmentKind::MainPositive)
        .count();
    let main_neg_count = segments
        .iter()
        .filter(|x| x.kind == SegmentKind::MainNegative)
        .count();
    let expected_mains = (layers * packs) as usize;
    let specified_invalid = [
        input.wiring.main_positive_cell,
        input.wiring.main_negative_cell,
    ]
    .iter()
    .filter(|c| c.is_some_and(|idx| !present.contains(&idx)))
    .count();
    let same_terminal = input.wiring.main_positive_cell.is_some()
        && input.wiring.main_positive_cell == input.wiring.main_negative_cell;
    let wir2_fail = specified_invalid > 0
        || same_terminal
        || main_pos_count < expected_mains
        || main_neg_count < expected_mains;
    checks.push(mk_check(
        "wir-2",
        CheckCategory::Wiring,
        if wir2_fail {
            CheckStatus::Fail
        } else {
            CheckStatus::Pass
        },
        "总正总负位置",
        format!(
            "总正 {} 处{}、总负 {} 处{}{}{}",
            main_pos_count,
            input
                .wiring
                .main_positive_cell
                .map(|c| format!("（指定落点电芯 {}）", c))
                .unwrap_or_default(),
            main_neg_count,
            input
                .wiring
                .main_negative_cell
                .map(|c| format!("（指定落点电芯 {}）", c))
                .unwrap_or_default(),
            if specified_invalid > 0 {
                format!("；{} 个指定落点无效/被删", specified_invalid)
            } else {
                String::new()
            },
            if same_terminal {
                "；总正总负指定同一颗电芯"
            } else {
                ""
            }
        ),
        if wir2_fail {
            Some("修正总正/总负落点或恢复被删主回路段".into())
        } else {
            None
        },
    ));

    // wir-3 拓扑连通性（union-find，逐块判定：块间并联不靠连接片连通）
    let pos_of: BTreeMap<u32, usize> = cells
        .iter()
        .enumerate()
        .map(|(i, c)| (c.index, i))
        .collect();
    let mut parent: Vec<usize> = (0..cells.len()).collect();
    fn find(parent: &mut [usize], mut x: usize) -> usize {
        while parent[x] != x {
            parent[x] = parent[parent[x]];
            x = parent[x];
        }
        x
    }
    for seg in segments {
        if seg.from_cell == seg.to_cell {
            continue;
        }
        if let (Some(&a), Some(&b)) = (pos_of.get(&seg.from_cell), pos_of.get(&seg.to_cell)) {
            let (ra, rb) = (find(&mut parent, a), find(&mut parent, b));
            if ra != rb {
                parent[ra] = rb;
            }
        }
    }
    let mut disconnected = 0usize;
    let mut components_total = 0usize;
    for pack in 0..packs {
        for layer in 0..layers {
            let block: Vec<usize> = cells
                .iter()
                .enumerate()
                .filter(|(_, c)| c.pack_index == pack && c.layer_index == layer)
                .map(|(i, _)| i)
                .collect();
            if block.is_empty() {
                continue;
            }
            let mut sizes: BTreeMap<usize, usize> = BTreeMap::new();
            for &i in &block {
                *sizes.entry(find(&mut parent, i)).or_insert(0) += 1;
            }
            components_total += sizes.len();
            let largest = sizes.values().copied().max().unwrap_or(0);
            disconnected += block.len() - largest;
        }
    }
    let missing_mains = expected_mains * 2 - main_pos_count - main_neg_count;
    let wir3_fail = !excluded.is_empty() || disconnected > 0 || missing_mains > 0;
    checks.push(mk_check(
        "wir-3",
        CheckCategory::Wiring,
        if wir3_fail {
            CheckStatus::Fail
        } else {
            CheckStatus::Pass
        },
        "拓扑连通性",
        format!(
            "被删电芯 {} 颗，未连接/断路电芯 {} 颗，缺失总正/总负 {} 处，连通分量 {} 个（{} 块）",
            excluded.len(),
            disconnected,
            missing_mains,
            components_total,
            layers * packs
        ),
        if wir3_fail {
            Some("恢复被删电芯/连接片，或用手工连接补通断路".into())
        } else {
            None
        },
    ));

    // drw-1 出图完整性
    checks.push(mk_check(
        "drw-1",
        CheckCategory::Drawing,
        if cells.is_empty() {
            CheckStatus::Fail
        } else if fit_fail {
            CheckStatus::Warn
        } else {
            CheckStatus::Pass
        },
        "出图完整性",
        "展开 DXF（含 CUT/BEND/ANNOTATION）/ 支架 STL / 接线示意图 / 1:1 纸样 / BOM 可出车间包"
            .into(),
        if fit_fail {
            Some("先解决箱体余量再出图".into())
        } else {
            None
        },
    ));

    // drw-2 认证包装
    checks.push(mk_check(
        "drw-2",
        CheckCategory::Drawing,
        CheckStatus::Warn,
        "认证包装",
        "报价未含认证、危包与运费，见防漏项清单".into(),
        Some("在报价屏逐项确认".into()),
    ));

    checks
}

/// 接线示意图（俯视，画第 0 层全部包）：编号用 label，段线只画现存 segment
///（被删段自然不画），总正/总负标记落在 segment 实际落点电芯上。
fn wiring_svg(
    input: &DesignInput,
    cells: &[PlacedCell],
    segments: &[BusbarSegment],
    capacity_ah: f64,
) -> String {
    let layers = input.layers.max(1);
    let packs = input.packs.max(1);
    let shown: Vec<&PlacedCell> = cells.iter().filter(|c| c.layer_index == 0).collect();
    let fw = input.cell.footprint_w().max(1.0);
    let fd = input.cell.footprint_d().max(1.0);
    let (min_x, max_x, min_z, max_z) = shown.iter().fold(
        (
            f64::INFINITY,
            f64::NEG_INFINITY,
            f64::INFINITY,
            f64::NEG_INFINITY,
        ),
        |(a, b, c, d), cell| {
            (
                a.min(cell.x_mm),
                b.max(cell.x_mm),
                c.min(cell.z_mm),
                d.max(cell.z_mm),
            )
        },
    );
    let (min_x, max_x, min_z, max_z) = if shown.is_empty() {
        (0.0, fw, 0.0, fd)
    } else {
        (min_x, max_x, min_z, max_z)
    };
    let span_x = (max_x - min_x + fw).max(fw);
    let span_z = (max_z - min_z + fd).max(fd);
    let scale = (720.0 / span_x).min(520.0 / span_z).min(3.0);
    let w = (span_x * scale + 80.0) as i32;
    let h = (span_z * scale + 110.0) as i32;
    let px = |x: f64| 40.0 + (x - min_x + fw / 2.0) * scale;
    let py = |z: f64| 70.0 + (z - min_z + fd / 2.0) * scale;
    let mut svg = format!("<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{}\" height=\"{}\" viewBox=\"0 0 {} {}\"><rect width=\"100%\" height=\"100%\" fill=\"#101418\"/><text x=\"16\" y=\"28\" fill=\"#e8edf2\" font-size=\"15\" font-family=\"sans-serif\">接线示意图 {}S{}P · {}层×{}包 · {:.1}V {:.0}Ah · 汇流片 {} {}mm</text><text x=\"16\" y=\"50\" fill=\"#d9534f\" font-size=\"12\">B+ 总正</text><text x=\"80\" y=\"50\" fill=\"#4a90d9\" font-size=\"12\">B− 总负</text>",
        w, h, w, h, input.series, input.parallel, layers, packs,
        input.series as f64 * input.cell.nominal_voltage_v, capacity_ah,
        input.busbar.material.label(), input.busbar.width_mm);
    // 段线（仅第 0 层两端都在图的段；被删段不在 segments 中，自然不画）
    let shown_index: BTreeMap<u32, &PlacedCell> = shown.iter().map(|c| (c.index, *c)).collect();
    for seg in segments {
        if seg.from_cell == seg.to_cell {
            continue;
        }
        if let (Some(a), Some(b)) = (
            shown_index.get(&seg.from_cell),
            shown_index.get(&seg.to_cell),
        ) {
            svg += &format!("<line x1=\"{:.0}\" y1=\"{:.0}\" x2=\"{:.0}\" y2=\"{:.0}\" stroke=\"#8a94a3\" stroke-width=\"2\" opacity=\"0.55\"/>",
                px(a.x_mm), py(a.z_mm), px(b.x_mm), py(b.z_mm));
        }
    }
    let r = fw * scale / 2.0 * 0.92;
    for c in &shown {
        let cx = px(c.x_mm);
        let cy = py(c.z_mm);
        let color = if c.polarity > 0 { "#d9534f" } else { "#4a90d9" };
        svg += &format!("<circle cx=\"{:.0}\" cy=\"{:.0}\" r=\"{:.0}\" fill=\"#1c232b\" stroke=\"{}\" stroke-width=\"2\"/><text x=\"{:.0}\" y=\"{:.0}\" fill=\"#e8edf2\" font-size=\"11\" text-anchor=\"middle\" font-family=\"monospace\">{}</text><text x=\"{:.0}\" y=\"{:.0}\" fill=\"{}\" font-size=\"12\" text-anchor=\"middle\">{}</text>",
            cx, cy, r, color, cx, cy + 4.0, c.label, cx, cy - r - 3.0, color, if c.polarity > 0 { "+" } else { "−" });
    }
    // 总正/总负落点标记（按 wiring 实际落点，即 main 段的 from_cell）
    for seg in segments {
        let (mark, color) = match seg.kind {
            SegmentKind::MainPositive => ("B+", "#d9534f"),
            SegmentKind::MainNegative => ("B−", "#4a90d9"),
            _ => continue,
        };
        if let Some(c) = shown_index.get(&seg.from_cell) {
            svg += &format!("<circle cx=\"{:.0}\" cy=\"{:.0}\" r=\"{:.0}\" fill=\"none\" stroke=\"{}\" stroke-width=\"3\"/><text x=\"{:.0}\" y=\"{:.0}\" fill=\"{}\" font-size=\"13\" font-weight=\"bold\" text-anchor=\"middle\">{}</text>",
                px(c.x_mm), py(c.z_mm), r + 4.0, color, px(c.x_mm), py(c.z_mm) + r + 16.0, color, mark);
        }
    }
    svg += "</svg>";
    svg
}

fn dxf_line(s: &mut String, layer: &str, x1: f64, y1: f64, x2: f64, y2: f64) {
    s.push_str(&format!(
        "0\nLINE\n8\n{}\n10\n{:.2}\n20\n{:.2}\n11\n{:.2}\n21\n{:.2}\n",
        layer, x1, y1, x2, y2
    ));
}

fn dxf_rect(s: &mut String, layer: &str, x: f64, y: f64, rw: f64, rd: f64) {
    dxf_line(s, layer, x, y, x + rw, y);
    dxf_line(s, layer, x + rw, y, x + rw, y + rd);
    dxf_line(s, layer, x + rw, y + rd, x, y + rd);
    dxf_line(s, layer, x, y + rd, x, y);
}

/// 箱体展开 DXF（R12 ASCII，mm）：十字展开底板+四壁（有顶面开孔时加盖板），
/// 壁高按中性层折弯展开量 (π/2)(r+K·t) 修正，BEND 折弯线，CUT 开孔同形，
/// ANNOTATION 标注板厚/折弯半径/K 因子。
fn enclosure_dxf(input: &DesignInput, pack_w: f64, pack_d: f64) -> String {
    let e = &input.enclosure;
    let (w, d, h) = (e.inner_width_mm, e.inner_depth_mm, e.inner_height_mm);
    let t = e.plate_thickness_mm.max(0.0);
    let r_bend = e.bend_radius_mm.max(0.0);
    let bend_allowance = std::f64::consts::FRAC_PI_2 * (r_bend + e.k_factor * t);
    // 展开壁高：直边段 (h - r - t) + 中性层弧长；退化参数时不小于 h/2。
    let wall = (h - r_bend - t + bend_allowance).max(h / 2.0);
    let mut s = String::from("0\nSECTION\n2\nENTITIES\n");
    // 底板与四壁
    dxf_rect(&mut s, "OUTLINE", wall, wall, w, d);
    dxf_rect(&mut s, "OUTLINE", wall, 0.0, w, wall); // front
    dxf_rect(&mut s, "OUTLINE", wall, wall + d, w, wall); // back
    dxf_rect(&mut s, "OUTLINE", 0.0, wall, wall, d); // left
    dxf_rect(&mut s, "OUTLINE", wall + w, wall, wall, d); // right
    let has_top_cutout = input.cutouts.iter().any(|c| c.face == "top");
    if has_top_cutout {
        dxf_rect(&mut s, "OUTLINE", wall, 2.0 * wall + d, w, d); // 盖板
    }
    // BEND 折弯线：底板四边
    dxf_line(&mut s, "BEND", wall, wall, wall + w, wall);
    dxf_line(&mut s, "BEND", wall, wall + d, wall + w, wall + d);
    dxf_line(&mut s, "BEND", wall, wall, wall, wall + d);
    dxf_line(&mut s, "BEND", wall + w, wall, wall + w, wall + d);
    // 电芯落位参考
    dxf_rect(
        &mut s,
        "REF",
        wall + (w - pack_w) / 2.0,
        wall + (d - pack_d) / 2.0,
        pack_w,
        pack_d,
    );
    // 开孔 CUT：按面映射到展开面板，u/v 为相对面中心偏移。
    for cut in &input.cutouts {
        let (cx, cy) = match cut.face.as_str() {
            // front 壁在底板下方：展开 y 向下为壁高向上，故 v 取反
            "front" => (wall + w / 2.0 + cut.u_mm, wall / 2.0 - cut.v_mm),
            "back" => (wall + w / 2.0 + cut.u_mm, wall + d + wall / 2.0 + cut.v_mm),
            // left 壁在底板左方：展开 x 向左为壁高向上，故 v 取反；u 沿深度
            "left" => (wall / 2.0 - cut.v_mm, wall + d / 2.0 + cut.u_mm),
            "right" => (wall + w + wall / 2.0 + cut.v_mm, wall + d / 2.0 + cut.u_mm),
            "top" => (
                wall + w / 2.0 + cut.u_mm,
                2.0 * wall + d + d / 2.0 + cut.v_mm,
            ),
            // bottom 及其余未知面落到底板
            _ => (wall + w / 2.0 + cut.u_mm, wall + d / 2.0 + cut.v_mm),
        };
        // left/right 面上开孔宽沿深度、高沿壁高，展开后宽高互换。
        let (cw, ch) = if cut.face == "left" || cut.face == "right" {
            (cut.height_mm, cut.width_mm)
        } else {
            (cut.width_mm, cut.height_mm)
        };
        match cut.shape.as_str() {
            "circle" => {
                s.push_str(&format!(
                    "0\nCIRCLE\n8\nCUT\n10\n{:.2}\n20\n{:.2}\n40\n{:.2}\n",
                    cx,
                    cy,
                    cw.min(ch) / 2.0
                ));
            }
            "polygon" => {
                // 有顶点（手绘/工件投影）按顶点同形输出；无顶点六边形近似。
                // 顶点坐标为面内 (u,v)，按面映射到展开坐标的轴向/符号。
                let pts: Vec<(f64, f64)> = if cut.points.is_empty() {
                    (0..6)
                        .map(|i| {
                            let a = std::f64::consts::FRAC_PI_3 * i as f64;
                            (cx + cw / 2.0 * a.cos(), cy + ch / 2.0 * a.sin())
                        })
                        .collect()
                } else {
                    cut.points
                        .iter()
                        .map(|pt| match cut.face.as_str() {
                            "front" => (cx + pt.x_mm, cy - pt.z_mm),
                            "left" => (cx - pt.z_mm, cy + pt.x_mm),
                            "right" => (cx + pt.z_mm, cy + pt.x_mm),
                            _ => (cx + pt.x_mm, cy + pt.z_mm),
                        })
                        .collect()
                };
                for i in 0..pts.len() {
                    let (x1, y1) = pts[i];
                    let (x2, y2) = pts[(i + 1) % pts.len()];
                    dxf_line(&mut s, "CUT", x1, y1, x2, y2);
                }
            }
            "round-rect" => {
                // LINE 倒角近似圆角矩形
                let cr = cut.corner_radius_mm.clamp(0.0, (cw.min(ch)) / 2.0);
                let (x0, x1) = (cx - cw / 2.0, cx + cw / 2.0);
                let (y0, y1) = (cy - ch / 2.0, cy + ch / 2.0);
                let pts = [
                    (x0 + cr, y0),
                    (x1 - cr, y0),
                    (x1, y0 + cr),
                    (x1, y1 - cr),
                    (x1 - cr, y1),
                    (x0 + cr, y1),
                    (x0, y1 - cr),
                    (x0, y0 + cr),
                ];
                for i in 0..8 {
                    let (ax, ay) = pts[i];
                    let (bx, by) = pts[(i + 1) % 8];
                    dxf_line(&mut s, "CUT", ax, ay, bx, by);
                }
            }
            // rect 与未知形状按矩形
            _ => dxf_rect(&mut s, "CUT", cx - cw / 2.0, cy - ch / 2.0, cw, ch),
        }
    }
    let annotation_y = if has_top_cutout {
        2.0 * wall + 2.0 * d + 12.0
    } else {
        2.0 * wall + d + 12.0
    };
    s.push_str(&format!("0\nTEXT\n8\nANNOTATION\n10\n{:.2}\n20\n{:.2}\n40\n8\n1\nOpenPack unfold {:.0}x{:.0}x{:.0}mm plate t={}mm bend r={}mm K={} BA={:.2}mm wall-flat={:.2}mm\n0\nENDSEC\n0\nEOF\n",
        wall, annotation_y, w, d, h, t, r_bend, e.k_factor, bend_allowance, wall));
    s
}

fn bracket_stl(input: &DesignInput, cells: &[PlacedCell]) -> String {
    // 支架板 ASCII STL：底板盒体（孔位以注释标明，正式版布尔开孔）。
    // 坐标已居中，按电芯实际范围取板面。
    let fw = input.cell.footprint_w();
    let fd = input.cell.footprint_d();
    let (x0, x1, z0, z1) = if cells.is_empty() {
        (0.0, fw, 0.0, fd)
    } else {
        (
            cells.iter().map(|c| c.x_mm).fold(f64::INFINITY, f64::min) - fw / 2.0,
            cells
                .iter()
                .map(|c| c.x_mm)
                .fold(f64::NEG_INFINITY, f64::max)
                + fw / 2.0,
            cells.iter().map(|c| c.z_mm).fold(f64::INFINITY, f64::min) - fd / 2.0,
            cells
                .iter()
                .map(|c| c.z_mm)
                .fold(f64::NEG_INFINITY, f64::max)
                + fd / 2.0,
        )
    };
    let h = input.bracket.height_mm.max(2.0);
    let mut s = format!(
        "solid bracket {} cells hole_d={:.1} lip=1.2mm\n",
        cells.len(),
        fw + 0.4
    );
    let quad = |s: &mut String, a: [f64; 3], b: [f64; 3], c: [f64; 3], d4: [f64; 3]| {
        for tri in [[a, b, c], [a, c, d4]] {
            s.push_str(" facet normal 0 0 1\n  outer loop\n");
            for v in tri {
                s.push_str(&format!("   vertex {:.2} {:.2} {:.2}\n", v[0], v[1], v[2]));
            }
            s.push_str("  endloop\n endfacet\n");
        }
    };
    quad(&mut s, [x0, z0, h], [x1, z0, h], [x1, z1, h], [x0, z1, h]);
    quad(
        &mut s,
        [x0, z0, 0.0],
        [x0, z1, 0.0],
        [x1, z1, 0.0],
        [x1, z0, 0.0],
    );
    s.push_str("endsolid bracket\n");
    s
}

fn bom_csv(bom: &[BomLine]) -> String {
    let mut s = String::from("名称,规格,数量,单位,单价CNY,金额CNY,来源\n");
    for b in bom {
        s.push_str(&format!(
            "{},{},{},{},{:.2},{:.2},{}\n",
            b.name,
            b.spec.replace(',', " "),
            b.quantity,
            b.unit,
            b.unit_price_cny,
            b.amount_cny,
            if b.source == BomSource::Owned {
                "自有"
            } else {
                "需采购"
            }
        ));
    }
    s
}

fn report_html(input: &DesignInput, m: &Metrics, checks: &[Check], bom: &[BomLine]) -> String {
    let check_rows: String = checks
        .iter()
        .map(|c| {
            format!(
                "<tr><td>{:?}</td><td>{}</td><td>{}</td></tr>",
                c.status, c.title, c.detail
            )
        })
        .collect();
    let bom_rows: String = bom
        .iter()
        .map(|b| {
            format!(
                "<tr><td>{}</td><td>{}</td><td>{} {}</td><td>¥{:.2}</td></tr>",
                b.name, b.spec, b.quantity, b.unit, b.amount_cny
            )
        })
        .collect();
    format!("<!doctype html><html lang=\"zh\"><meta charset=\"utf-8\"><title>工程报告</title><style>body{{font-family:sans-serif;margin:32px;color:#17202a}}table{{border-collapse:collapse;width:100%}}td,th{{border:1px solid #ccd;padding:6px 10px;text-align:left}}</style><h1>OpenPack 工程报告</h1><p>{} · {}S{}P · {:.1}V {:.0}Ah {:.2}kWh · {} 颗 · {:.0}×{:.0}×{:.0}mm · {:.1}kg · 成本 ¥{:.0}</p><h2>体检</h2><table>{}</table><h2>BOM</h2><table>{}</table><p>快速模型为初筛，制造前请人工复核。</p></html>",
        input.scenario, input.series, input.parallel, m.voltage_v, m.capacity_ah, m.energy_kwh, m.cell_count, m.pack_width_mm, m.pack_depth_mm, m.pack_height_mm, m.weight_kg, m.cost_cny, check_rows, bom_rows)
}

fn busbar_template_html(input: &DesignInput, segments: &[BusbarSegment]) -> String {
    let rows: String = segments.iter().take(40).map(|s| format!("<div style=\"border:1px solid #333;width:{:.0}mm;height:{}mm;margin:4mm 0;padding:1mm;font-size:9pt\">{} {:.0}mm</div>", s.length_mm, input.busbar.width_mm, s.id, s.length_mm)).collect();
    format!("<!doctype html><html lang=\"zh\"><meta charset=\"utf-8\"><title>汇流片1:1纸样</title><body style=\"font-family:sans-serif\"><h2>汇流片 1:1 纸样（打印选实际大小100%）</h2><div style=\"width:100mm;border-top:2px solid #000\">100mm 校验尺</div>{}</body></html>", rows)
}

pub fn round2(v: f64) -> f64 {
    (v * 100.0).round() / 100.0
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_input() -> DesignInput {
        DesignInput {
            schema_version: 1,
            scenario: "叉车配重箱".into(),
            target_voltage_v: 48.0,
            target_capacity_ah: 200.0,
            load_current_a: 120.0,
            quantity: 10,
            enclosure: Enclosure {
                inner_width_mm: 640.0,
                inner_depth_mm: 480.0,
                inner_height_mm: 220.0,
                shape: EnclosureShape::Rect,
                extension_width_mm: 0.0,
                extension_depth_mm: 0.0,
                plate_thickness_mm: 1.5,
                bend_radius_mm: 2.0,
                k_factor: 0.42,
            },
            cell: standard_cells()[0].clone(),
            series: 16,
            parallel: 13,
            arrangement: Arrangement::Staggered,
            cell_gap_mm: 1.0,
            busbar: BusbarSpec {
                material: BusbarMaterial::Copper,
                width_mm: 20.0,
                thickness_mm: 2.0,
            },
            bracket: BracketSpec {
                enabled: true,
                wall_mm: 1.5,
                height_mm: 12.0,
                price_per_cell_cny: 0.8,
            },
            margin_mm: 6.0,
            supercap: None,
            layers: 1,
            packs: 1,
            start_corner: StartCorner::BackLeft,
            flow: Flow::RowFirst,
            terminal_same_side: false,
            custom_numbers: BTreeMap::new(),
            excluded_cells: Vec::new(),
            wiring: WiringSpec::default(),
            components: Vec::new(),
            cutouts: Vec::new(),
            wrap: WrapSpec::default(),
            flipped_cells: Vec::new(),
            layer_offsets: Vec::new(),
            segment_overrides: BTreeMap::new(),
            cell_offsets: BTreeMap::new(),
        }
    }

    /// 小算例：4S3P 直排、大箱体，便于手算坐标/编号。
    fn small_input() -> DesignInput {
        let mut input = sample_input();
        input.series = 4;
        input.parallel = 3;
        input.arrangement = Arrangement::Straight;
        input.target_voltage_v = 12.8;
        input.target_capacity_ah = 45.0;
        input.load_current_a = 60.0;
        input.enclosure.inner_width_mm = 800.0;
        input.enclosure.inner_depth_mm = 800.0;
        input.enclosure.inner_height_mm = 600.0;
        input
    }

    fn check_status<'a>(out: &'a DesignOutput, id: &str) -> &'a Check {
        out.checks.iter().find(|c| c.id == id).unwrap()
    }

    #[test]
    fn golden_forklift_48v() {
        let out = design(&sample_input());
        assert_eq!(out.metrics.cell_count, 208);
        assert_eq!(out.metrics.voltage_v, 51.2);
        assert_eq!(out.metrics.capacity_ah, 195.0);
        assert_eq!(out.metrics.rows, 16);
        assert_eq!(out.metrics.cols, 13);
        assert_eq!(out.metrics.layers, 1);
        assert_eq!(out.metrics.packs, 1);
        assert_eq!(out.balance_leads.len(), 17);
        assert_eq!(out.balance_leads[16].expected_voltage_v, 51.2);
        assert!(out.exports.dxf.contains("OUTLINE"));
        assert!(out.exports.dxf.contains("BEND"));
        assert!(out.wiring_svg.contains("接线示意图"));
        assert!(!out.bom.is_empty());
        assert_eq!(out.quote.tiers.len(), 3);
        // 坐标居中：x/z 范围关于原点对称（错排偏移已计入居中）
        let max_x = out.cells.iter().map(|c| c.x_mm).fold(f64::MIN, f64::max);
        let min_x = out.cells.iter().map(|c| c.x_mm).fold(f64::MAX, f64::min);
        assert!(
            (max_x + min_x).abs() < 0.02,
            "min_x={} max_x={}",
            min_x,
            max_x
        );
        // segment / check id 与 UI 对齐
        assert!(out.busbar_segments.iter().any(|s| s.id == "par-0-0"));
        assert!(out.busbar_segments.iter().any(|s| s.id == "ser-0"));
        assert!(out.busbar_segments.iter().any(|s| s.id == "main-positive"));
        assert!(out.busbar_segments.iter().any(|s| s.id == "main-negative"));
        let ids: Vec<&str> = out.checks.iter().map(|c| c.id.as_str()).collect();
        assert_eq!(
            ids,
            [
                "asm-1", "asm-2", "str-1", "str-2", "str-3", "ele-1", "ele-2", "ele-3", "ele-4",
                "wir-1", "wir-2", "wir-3", "drw-1", "drw-2"
            ]
        );
    }

    #[test]
    fn staggered_denser_than_straight() {
        let mut a = sample_input();
        a.arrangement = Arrangement::Straight;
        let straight = design(&a);
        let staggered = design(&sample_input());
        assert!(staggered.metrics.pack_depth_mm < straight.metrics.pack_depth_mm);
    }

    #[test]
    fn nickel_hotter_than_copper() {
        let copper = design(&sample_input());
        let mut input = sample_input();
        input.busbar.material = BusbarMaterial::Nickel;
        let nickel = design(&input);
        let max_rise = |o: &DesignOutput| {
            o.busbar_segments
                .iter()
                .map(|s| s.temperature_rise_c)
                .fold(0.0, f64::max)
        };
        assert!(max_rise(&nickel) > max_rise(&copper) * 3.0);
    }

    #[test]
    fn reverse_and_current_selection() {
        let cands = reverse(48.0, 200.0);
        assert!(cands.iter().any(|c| c.series == 15));
        assert!(cands
            .iter()
            .all(|c| c.layers == 1 && c.packs == 1 && !c.fit.is_empty() && c.cell.id == c.cell_id));
        let sel = current_selection(120.0, 16);
        assert_eq!(sel.connector, "AS150");
        assert!(sel.anti_spark);
    }

    #[test]
    fn supercap_energy_formula() {
        // 3000F 2.7V 放到 1.35V：75% 能量 ≈ 2.28Wh
        let wh = supercap_usable_wh(3000.0, 2.7, 1.35);
        assert!((wh - 2.28).abs() < 0.05, "wh={}", wh);
    }

    #[test]
    fn red_flag_fake_18650() {
        let mut cell = standard_cells()[2].clone();
        cell.capacity_ah = 9.9;
        assert!(!cell_red_flags(&cell).is_empty());
    }

    #[test]
    fn deterministic_output() {
        let a = serde_json::to_string(&design(&sample_input())).unwrap();
        let b = serde_json::to_string(&design(&sample_input())).unwrap();
        assert_eq!(a, b);
    }

    #[test]
    fn multi_layer_pack_count_capacity_height() {
        let mut input = small_input();
        input.layers = 2;
        input.packs = 3;
        let out = design(&input);
        assert_eq!(out.metrics.cell_count, 4 * 3 * 2 * 3);
        assert_eq!(out.cells.len(), 72);
        assert_eq!(out.metrics.capacity_ah, 3.0 * 15.0 * 6.0);
        assert_eq!(out.metrics.voltage_v, 12.8);
        // 高 = 2*140 + 14 + 支架12 + 18 + 包覆4.5
        assert_eq!(out.metrics.pack_height_mm, 328.5);
        assert_eq!(out.metrics.layers, 2);
        assert_eq!(out.metrics.packs, 3);
        // 第 1 层底面高度 = 140+14
        assert!(out
            .cells
            .iter()
            .filter(|c| c.layer_index == 1)
            .all(|c| c.y_mm == 154.0));
        // 多层多包 segment id 带后缀，单层单包式 id 不出现
        assert!(out.busbar_segments.iter().any(|s| s.id == "par-0-0-L1P2"));
        assert!(out
            .busbar_segments
            .iter()
            .any(|s| s.id == "main-positive-L0P0"));
        assert!(!out.busbar_segments.iter().any(|s| s.id == "par-0-0"));
        // BOM：层间隔板 (2-1)*3 张、包间连接线 2 套
        let sep = out.bom.iter().find(|b| b.name == "层间隔板").unwrap();
        assert_eq!(sep.quantity, 3.0);
        let link = out.bom.iter().find(|b| b.name == "包间连接线").unwrap();
        assert_eq!(link.quantity, 2.0);
        // 拓扑逐块判定：多层多包本身不算断路
        assert_eq!(check_status(&out, "wir-3").status, CheckStatus::Pass);
    }

    #[test]
    fn start_corner_mirrors_coordinates() {
        let base = design(&small_input());
        let cell0 = |out: &DesignOutput| {
            let c = out.cells.iter().find(|c| c.index == 0).unwrap();
            (c.x_mm, c.z_mm)
        };
        let (bx, bz) = cell0(&base);
        assert!(
            bx < 0.0 && bz < 0.0,
            "back-left 起始应在 -X/-Z: {} {}",
            bx,
            bz
        );
        for (corner, sx, sz) in [
            (StartCorner::BackRight, -1.0, 1.0),
            (StartCorner::FrontLeft, 1.0, -1.0),
            (StartCorner::FrontRight, -1.0, -1.0),
        ] {
            let mut input = small_input();
            input.start_corner = corner;
            let (x, z) = cell0(&design(&input));
            assert_eq!(x, sx * bx, "{:?} x", corner);
            assert_eq!(z, sz * bz, "{:?} z", corner);
        }
    }

    #[test]
    fn flow_col_first_transposes_grid() {
        let row = design(&small_input());
        assert_eq!((row.metrics.rows, row.metrics.cols), (4, 3));
        let mut input = small_input();
        input.flow = Flow::ColFirst;
        let col = design(&input);
        assert_eq!((col.metrics.rows, col.metrics.cols), (3, 4));
        // 圆柱占地为正方形：转置后宽深互换
        assert_eq!(col.metrics.pack_width_mm, row.metrics.pack_depth_mm);
        assert_eq!(col.metrics.pack_depth_mm, row.metrics.pack_width_mm);
        // seriesIndex/parallelIndex 语义不变：index 1 仍是 0 串 1 并，但坐标沿 Z
        let c1 = col.cells.iter().find(|c| c.index == 1).unwrap();
        assert_eq!((c1.series_index, c1.parallel_index), (0, 1));
        let c0 = col.cells.iter().find(|c| c.index == 0).unwrap();
        assert_eq!(c1.x_mm, c0.x_mm);
        assert!(c1.z_mm > c0.z_mm);
    }

    #[test]
    fn custom_numbers_lock_and_conflict_shift() {
        let mut input = small_input();
        input.custom_numbers.insert("0".into(), 5);
        input.custom_numbers.insert("1".into(), 5);
        let out = design(&input);
        let label = |idx: u32| out.cells.iter().find(|c| c.index == idx).unwrap().label;
        assert_eq!(label(0), 5);
        assert_eq!(label(1), 6, "冲突后者顺延到未用号");
        let labels: BTreeSet<u32> = out.cells.iter().map(|c| c.label).collect();
        assert_eq!(labels.len(), out.cells.len());
        // SVG 编号用 label
        assert!(out.wiring_svg.contains(">5</text>"));
    }

    #[test]
    fn excluded_and_removed_topology_fail() {
        let mut input = small_input();
        input.excluded_cells = vec![0];
        let out = design(&input);
        assert_eq!(out.metrics.cell_count, 11);
        assert!(!out.cells.iter().any(|c| c.index == 0));
        // BOM 电芯按现存数、支架按总数
        assert_eq!(
            out.bom.iter().find(|b| b.name == "电芯").unwrap().quantity,
            11.0
        );
        assert_eq!(
            out.bom
                .iter()
                .find(|b| b.name == "电芯支架")
                .unwrap()
                .quantity,
            12.0
        );
        // 相关 segment 跳过
        assert!(!out.busbar_segments.iter().any(|s| s.id == "par-0-0"));
        let wir3 = check_status(&out, "wir-3");
        assert_eq!(wir3.status, CheckStatus::Fail);
        assert!(wir3.detail.contains("被删电芯 1 颗"), "{}", wir3.detail);

        // 只删连接片：ser-0 被删导致串组间断路
        let mut input = small_input();
        input.wiring.removed_segment_ids = vec!["ser-0".into()];
        let out = design(&input);
        assert!(!out.busbar_segments.iter().any(|s| s.id == "ser-0"));
        let wir3 = check_status(&out, "wir-3");
        assert_eq!(wir3.status, CheckStatus::Fail);
        assert!(
            wir3.detail.contains("未连接/断路电芯 3 颗"),
            "{}",
            wir3.detail
        );
    }

    #[test]
    fn manual_links_and_main_terminal_override() {
        let mut input = small_input();
        input.wiring.removed_segment_ids = vec!["ser-0".into()];
        input.wiring.manual_links = vec![ManualLink {
            from_cell: 2,
            to_cell: 5,
            waypoints: Vec::new(),
            width_mm: None,
            thickness_mm: None,
        }];
        input.wiring.main_positive_cell = Some(10);
        input.wiring.main_negative_cell = Some(1);
        let out = design(&input);
        let manual = out
            .busbar_segments
            .iter()
            .find(|s| s.id == "manual-0")
            .unwrap();
        assert_eq!(manual.kind, SegmentKind::Series);
        assert_eq!(manual.current_a, 60.0, "手工连接全电流");
        // 手工连接补通后拓扑恢复
        assert_eq!(check_status(&out, "wir-3").status, CheckStatus::Pass);
        let pos = out
            .busbar_segments
            .iter()
            .find(|s| s.id == "main-positive")
            .unwrap();
        assert_eq!((pos.from_cell, pos.to_cell), (10, 10));
        let neg = out
            .busbar_segments
            .iter()
            .find(|s| s.id == "main-negative")
            .unwrap();
        assert_eq!((neg.from_cell, neg.to_cell), (1, 1));
        assert_eq!(check_status(&out, "wir-2").status, CheckStatus::Pass);
    }

    #[test]
    fn terminal_same_side_all_positive() {
        let mut input = small_input();
        input.terminal_same_side = true;
        let out = design(&input);
        assert!(out.cells.iter().all(|c| c.polarity == 1));
        let out = design(&small_input());
        assert!(out
            .cells
            .iter()
            .all(|c| c.polarity == if c.series_index % 2 == 0 { 1 } else { -1 }));
    }

    #[test]
    fn measure_distance_between_cells() {
        let out = design(&small_input());
        // index0 与 index1 并联相邻：pitch = 32+1
        assert_eq!(measure_distance_mm(&out.cells, 0, 1), Some(33.0));
        assert_eq!(measure_distance_mm(&out.cells, 0, 0), Some(0.0));
        assert_eq!(measure_distance_mm(&out.cells, 0, 999), None);
        // 跨层距离含 y 差（层底面距 154）
        let mut input = small_input();
        input.layers = 2;
        let out = design(&input);
        let top_same_xy = cell_index(0, 1, 0, 0, 2, 4, 3);
        assert_eq!(measure_distance_mm(&out.cells, 0, top_same_xy), Some(154.0));
    }

    #[test]
    fn cutouts_dxf_cut_layer_and_bounds_check() {
        let mut input = small_input();
        input.cutouts = vec![
            CutoutSpec {
                id: "c1".into(),
                face: "front".into(),
                shape: "rect".into(),
                width_mm: 60.0,
                height_mm: 30.0,
                u_mm: 0.0,
                v_mm: 0.0,
                corner_radius_mm: 0.0,
                ..Default::default()
            },
            CutoutSpec {
                id: "c2".into(),
                face: "top".into(),
                shape: "circle".into(),
                width_mm: 40.0,
                height_mm: 40.0,
                u_mm: 10.0,
                v_mm: 0.0,
                corner_radius_mm: 0.0,
                ..Default::default()
            },
            CutoutSpec {
                id: "c3".into(),
                face: "back".into(),
                shape: "polygon".into(),
                width_mm: 50.0,
                height_mm: 50.0,
                u_mm: 0.0,
                v_mm: 0.0,
                corner_radius_mm: 0.0,
                ..Default::default()
            },
            CutoutSpec {
                id: "c4".into(),
                face: "front".into(),
                shape: "round-rect".into(),
                width_mm: 80.0,
                height_mm: 40.0,
                u_mm: 0.0,
                v_mm: 100.0,
                corner_radius_mm: 6.0,
                ..Default::default()
            },
        ];
        let out = design(&input);
        assert!(out.exports.dxf.contains("CUT"));
        assert!(out.exports.dxf.contains("CIRCLE"));
        assert!(out.exports.dxf.contains("BEND"));
        assert!(out.exports.dxf.contains("ANNOTATION"));
        assert!(out.exports.dxf.contains("K=0.42"));
        assert_eq!(check_status(&out, "str-3").status, CheckStatus::Pass);
        assert_eq!(
            out.bom
                .iter()
                .find(|b| b.name == "面板开孔加工")
                .unwrap()
                .quantity,
            4.0
        );
        // 越界开孔进 str-3
        input.cutouts[0].u_mm = 10000.0;
        let out = design(&input);
        let str3 = check_status(&out, "str-3");
        assert_eq!(str3.status, CheckStatus::Fail);
        assert!(str3.detail.contains("开孔 c1"), "{}", str3.detail);
    }

    #[test]
    fn components_bom_and_interference() {
        let mut input = small_input();
        input.components = vec![ComponentSpec {
            id: "k1".into(),
            kind: "connector".into(),
            label: "高压接插件".into(),
            width_mm: 46.0,
            height_mm: 38.0,
            depth_mm: 10.0,
            face: "front".into(),
            u_mm: 0.0,
            // v 相对面中心：箱高 600，包高约 175，v=-220 使投影压在包体高度内
            v_mm: -220.0,
            price_cny: 58.0,
            ..Default::default()
        }];
        let out = design(&input);
        let line = out.bom.iter().find(|b| b.name == "高压接插件").unwrap();
        assert_eq!(line.amount_cny, 58.0);
        assert_eq!(check_status(&out, "str-3").status, CheckStatus::Pass);
        // 深度超过前面余量且投影压包体 -> 干涉
        input.components[0].depth_mm = 10000.0;
        let out = design(&input);
        let str3 = check_status(&out, "str-3");
        assert_eq!(str3.status, CheckStatus::Fail);
        assert!(str3.detail.contains("干涉"), "{}", str3.detail);
    }

    #[test]
    fn wrap_changes_pack_size() {
        let with = design(&small_input());
        let mut input = small_input();
        input.wrap.enabled = false;
        let without = design(&input);
        // 三层和 4.5：宽深各差 9，高差 4.5
        assert_eq!(
            with.metrics.pack_width_mm - without.metrics.pack_width_mm,
            9.0
        );
        assert_eq!(
            with.metrics.pack_depth_mm - without.metrics.pack_depth_mm,
            9.0
        );
        assert_eq!(
            with.metrics.pack_height_mm - without.metrics.pack_height_mm,
            4.5
        );
        assert!(with
            .bom
            .iter()
            .find(|b| b.name == "辅料")
            .unwrap()
            .spec
            .contains("环氧板1mm/泡棉2mm/外壳1.5mm"));
    }

    #[test]
    fn flipped_polarity_and_layer_offset_margins() {
        let mut input = small_input();
        input.layers = 2;
        input.flipped_cells = vec![0];
        input.layer_offsets = vec![
            LayerOffset {
                x_mm: 0.0,
                z_mm: 0.0,
            },
            LayerOffset {
                x_mm: 40.0,
                z_mm: -25.0,
            },
        ];
        let out = design(&input);
        let c0 = out.cells.iter().find(|c| c.index == 0).unwrap();
        assert_eq!(c0.polarity, -1, "翻转极性取反");
        let l0 = out
            .cells
            .iter()
            .find(|c| c.layer_index == 0 && c.series_index == 0 && c.parallel_index == 0)
            .unwrap();
        let l1 = out
            .cells
            .iter()
            .find(|c| c.layer_index == 1 && c.series_index == 0 && c.parallel_index == 0)
            .unwrap();
        assert!((l1.x_mm - l0.x_mm - 40.0).abs() < 0.01);
        assert!((l1.z_mm - l0.z_mm + 25.0).abs() < 0.01);
        assert!((out.margins_mm.left - out.margins_mm.right - 40.0).abs() < 0.01);
        assert!((out.margins_mm.front - out.margins_mm.back - 25.0).abs() < 0.01);
    }

    #[test]
    fn manual_waypoints_length_and_segment_override() {
        let mut input = small_input();
        let base = design(&input);
        let a = base.cells.iter().find(|c| c.index == 0).unwrap().clone();
        let b = base.cells.iter().find(|c| c.index == 11).unwrap().clone();
        input.wiring.manual_links = vec![ManualLink {
            from_cell: 0,
            to_cell: 11,
            waypoints: vec![Waypoint {
                x_mm: a.x_mm,
                z_mm: b.z_mm,
                y_mm: None,
            }],
            width_mm: Some(20.0),
            thickness_mm: Some(1.0),
        }];
        input.segment_overrides.insert(
            "manual-0".into(),
            SegmentOverride {
                material: Some(BusbarMaterial::Nickel),
                width_mm: Some(10.0),
                thickness_mm: Some(0.5),
            },
        );
        let out = design(&input);
        let manual = out
            .busbar_segments
            .iter()
            .find(|s| s.id == "manual-0")
            .unwrap();
        let expect = (b.z_mm - a.z_mm).abs() + (b.x_mm - a.x_mm).abs();
        assert!(
            (manual.length_mm - expect).abs() < 0.1,
            "折线长度 {} vs {}",
            manual.length_mm,
            expect
        );
        assert_eq!(manual.waypoints.len(), 1);
        assert!(manual.temperature_rise_c > 5.0);
    }

    #[test]
    fn polygon_cutout_points_dxf_and_bounds() {
        let mut input = small_input();
        input.cutouts = vec![CutoutSpec {
            id: "cut-poly".into(),
            face: "front".into(),
            shape: "polygon".into(),
            width_mm: 80.0,
            height_mm: 40.0,
            points: vec![
                Waypoint {
                    x_mm: -40.0,
                    z_mm: -20.0,
                    y_mm: None,
                },
                Waypoint {
                    x_mm: 40.0,
                    z_mm: -20.0,
                    y_mm: None,
                },
                Waypoint {
                    x_mm: 20.0,
                    z_mm: 20.0,
                    y_mm: None,
                },
                Waypoint {
                    x_mm: -20.0,
                    z_mm: 20.0,
                    y_mm: None,
                },
            ],
            ..Default::default()
        }];
        let out = design(&input);
        assert!(out.exports.dxf.contains("CUT"));
        assert_eq!(check_status(&out, "str-3").status, CheckStatus::Pass);
        input.cutouts[0].u_mm = 10000.0;
        let out2 = design(&input);
        assert_eq!(check_status(&out2, "str-3").status, CheckStatus::Fail);
    }

    #[test]
    fn single_cell_offset_and_double_parallel_polarity() {
        let mut input = small_input();
        input.parallel = 2;
        input.cell_offsets.insert(
            "0".into(),
            Waypoint {
                x_mm: 17.0,
                z_mm: -9.0,
                y_mm: None,
            },
        );
        let out = design(&input);
        let c0 = out.cells.iter().find(|c| c.index == 0).unwrap();
        let c1 = out.cells.iter().find(|c| c.index == 1).unwrap();
        // 双并后串：同一串组两颗同极性，相邻串组翻转
        assert_eq!(c0.polarity, 1);
        assert_eq!(c1.polarity, 1);
        let s1: Vec<_> = out.cells.iter().filter(|c| c.series_index == 1).collect();
        assert!(s1.iter().all(|c| c.polarity == -1));
        let mut base_input = small_input();
        base_input.parallel = 2;
        let base = design(&base_input);
        let b0 = base.cells.iter().find(|c| c.index == 0).unwrap();
        assert!((c0.x_mm - b0.x_mm - 17.0).abs() < 0.01);
        assert!((c0.z_mm - b0.z_mm + 9.0).abs() < 0.01);
    }

    #[test]
    fn old_json_without_new_fields_deserializes() {
        // 旧版 sample-input.json 形状：无 layers/packs/wrap/钣金字段等
        let old = r#"{"schemaVersion":1,"scenario":"叉车配重箱","targetVoltageV":48,"targetCapacityAh":200,"loadCurrentA":120,"quantity":10,"enclosure":{"innerWidthMm":640,"innerDepthMm":480,"innerHeightMm":220,"shape":"rect","extensionWidthMm":0,"extensionDepthMm":0},"cell":{"id":"32140-lfp-15ah","name":"32140 LFP 15Ah","chemistry":"LFP","form":"cylindrical","diameterMm":32,"heightMm":140,"capacityAh":15,"nominalVoltageV":3.2,"weightG":305,"priceCny":28,"internalResistanceMohm":1.2},"series":16,"parallel":13,"arrangement":"staggered","cellGapMm":1,"busbar":{"material":"copper","widthMm":20,"thicknessMm":2},"bracket":{"enabled":true,"wallMm":1.5,"heightMm":12,"pricePerCellCny":0.8},"marginMm":6}"#;
        let input: DesignInput = serde_json::from_str(old).unwrap();
        assert_eq!(input.layers, 1);
        assert_eq!(input.packs, 1);
        assert_eq!(input.start_corner, StartCorner::BackLeft);
        assert_eq!(input.flow, Flow::RowFirst);
        assert!(!input.terminal_same_side);
        assert!(input.wrap.enabled);
        assert_eq!(input.wrap.epoxy_mm, 1.0);
        assert_eq!(input.enclosure.plate_thickness_mm, 1.5);
        assert_eq!(input.enclosure.bend_radius_mm, 2.0);
        assert_eq!(input.enclosure.k_factor, 0.42);
        let out = design(&input);
        assert_eq!(out.metrics.cell_count, 208);
        // 输出含新字段 camelCase
        let json = serde_json::to_string(&out).unwrap();
        for key in [
            "\"layerIndex\"",
            "\"packIndex\"",
            "\"label\"",
            "\"layers\"",
            "\"packs\"",
        ] {
            assert!(json.contains(key), "missing {}", key);
        }
        // 输入新字段 camelCase 往返
        let mut input = small_input();
        input.layers = 2;
        input.custom_numbers.insert("3".into(), 99);
        input.wiring.main_positive_cell = Some(3);
        let json = serde_json::to_string(&input).unwrap();
        for key in [
            "\"startCorner\":\"back-left\"",
            "\"flow\":\"row-first\"",
            "\"terminalSameSide\"",
            "\"customNumbers\"",
            "\"excludedCells\"",
            "\"removedSegmentIds\"",
            "\"manualLinks\"",
            "\"mainPositiveCell\"",
            "\"plateThicknessMm\"",
            "\"bendRadiusMm\"",
            "\"kFactor\"",
        ] {
            assert!(json.contains(key), "missing {}", key);
        }
        let back: DesignInput = serde_json::from_str(&json).unwrap();
        assert_eq!(back, input);
    }
}
