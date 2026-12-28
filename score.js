// 出船確度の計算。基準を直すときは、このファイルの PORTS だけを変える。
// 数字はどれも推定。欠航と出船の実績が増えたら見直す。
(function (root) {
  "use strict";
  const FROM = 4, TO = 14; // 釣行の時間帯（日本時間）

  // near: 時間ごとの波、wind: 風、jma: 気象庁の波。[この値以上なら, 確度の上限]
  const PORTS = {
    noh: {
      name: "能生", mark: "能", place: "能生沖（新潟県）", lat: 37.15, lon: 137.98, office: "150000", area: "上越",
      waveCurve: [[1, 1], [1.5, 0.75], [2, 0.45], [2.5, 0.25], [3, 0.1], [3.5, 0]],
      windCurve: [[7, 1], [10, 0.6], [13, 0.2], [15, 0]],
      onshoreCurve: [[5, 1], [7, 0.7], [10, 0.15], [12, 0]], // 西〜北〜北東の風
      near: [[2.5, 10], [2, 20], [1.5, 60]],
      wind: [[13, 10], [10, 20], [8, 55]],
      onshore: [[10, 10], [6, 30]], // 子丸の実績92日（2026/9/25〜12/25）で見直し。6〜8m/sの15日は出船0日
      jma: [[3, 15], [2.5, 25], [2, 45], [1.5, 70]],
      thunder: 35,
      sea: { fierce: 5, strong: 15, fresh: 50 },
      before: [[5, 30], [3.5, 50]], // 前日の波。うねりが残る
      far: 80
    },
    yaizu: {
      name: "焼津", mark: "焼", place: "焼津沖・大井川沖（静岡県）", lat: 34.82, lon: 138.40, office: "220000", area: "中部",
      // 焼津港の船が出た28日（2026/10/1〜12/25）で見直し。波が低ければ風10m/s前後でも出ている
      waveCurve: [[1, 1], [1.2, 0.85], [1.4, 0.5], [1.8, 0.2], [2.2, 0]],
      windCurve: [[10, 1], [12, 0.65], [14, 0.25], [16, 0]],
      onshoreCurve: null,
      near: [[2, 5], [1.7, 15], [1.4, 40], [1.2, 70]],
      wind: [[14, 10], [13, 25], [12, 45], [10, 70]],
      onshore: [],
      jma: [[4, 5], [3, 15], [2.5, 30], [2, 50], [1.5, 75]],
      thunder: 35,
      sea: { fierce: 5, strong: 20, fresh: 70 },
      before: [],
      far: 85
    }
  };

  const WINDS = ["北", "北東", "東", "南東", "南", "南西", "西", "北西"];
  const windName = d => (d == null ? "" : WINDS[Math.round(d / 45) % 8]);
  const half = s => String(s == null ? "" : s).replace(/[０-９．]/g, c => String.fromCharCode(c.charCodeAt(0) - 65248)).replace(/\s+/g, " ").trim().slice(0, 160);
  const metersIn = s => (half(s).match(/[\d.]+(?=\s*メートル)/g) || []).map(Number);
  const isOnshore = d => d != null && (d >= 247.5 || d <= 67.5);

  const along = (v, points) => {
    if (v <= points[0][0]) return points[0][1];
    for (let i = 1; i < points.length; i++) {
      const [x, y] = points[i], [a, b] = points[i - 1];
      if (v <= x) return b + (y - b) * (v - a) / (x - a);
    }
    return points[points.length - 1][1];
  };
  const worst3 = list => { const s = list.slice().sort((a, b) => a - b).slice(0, 3); return s.reduce((a, b) => a + b, 0) / s.length; };
  const limitOf = (v, steps) => { const hit = steps.find(([limit]) => v >= limit); return hit ? hit[1] : 100; };
  const top = (list, key) => list.reduce((a, b) => (b[key] > a[key] ? b : a));

  // hours: その日の [{hour, wave, period, wind, dir, gust}]、before: 前日の波の最大、jma: {wave, wind, sky}、ahead: 何日先か
  function judge(port, hours, before, jma, ahead) {
    const span = hours.filter(h => h.hour >= FROM && h.hour <= TO && h.wave != null && h.wind != null);
    if (span.length < 8) return null;
    const high = top(span, "wave"), windy = top(span, "wind"), blow = span.filter(h => port.onshore.length && isOnshore(h.dir));
    const wave = worst3(span.map(h => along(h.wave, port.waveCurve)));
    const wind = worst3(span.map(h => along(h.wind, port.onshoreCurve && isOnshore(h.dir) ? port.onshoreCurve : port.windCurve)));
    const base = Math.min(90, Math.round(wave * wind * 20) * 5);

    const checks = [];
    const add = (label, value, limit, short) => checks.push({ label, value, limit, short });
    add("波の高さ", "最大 " + high.wave.toFixed(1) + " m（" + high.hour + "時）", limitOf(high.wave, port.near), "波が最大" + high.wave.toFixed(1) + "m");
    let windLimit = limitOf(windy.wind, port.wind), w = windy;
    if (blow.length) { const b = top(blow, "wind"), l = limitOf(b.wind, port.onshore); if (l < windLimit) { windLimit = l; w = b; } }
    add("風の強さ", windName(windy.dir) + " 最大 " + windy.wind.toFixed(0) + " m/s（" + windy.hour + "時）", windLimit, windName(w.dir) + "の風が" + w.wind.toFixed(0) + "m/s");
    if (jma) {
      const m = metersIn(jma.wave), sea = half(jma.wind).split("海上").pop();
      if (m.length) add("気象庁の波", m.join("→") + " m" + (/うねり/.test(jma.wave) ? "（うねり）" : ""), limitOf(Math.max(...m), port.jma), "気象庁の波が" + Math.max(...m) + "m");
      const kind = /非常に強|猛烈/.test(sea) ? "fierce" : /やや強/.test(sea) ? "fresh" : /強/.test(sea) ? "strong" : "";
      const words = { fierce: "非常に強い風", strong: "強い風", fresh: "やや強い風" };
      if (half(jma.wind)) add("海上の風（気象庁）", words[kind] || "強風の予報なし", kind ? port.sea[kind] : 100, "海上で" + (words[kind] || ""));
      if (/雷/.test(jma.sky)) add("雷", "予報あり", port.thunder, "雷の予報");
    }
    if (before != null && port.before.length) add("前日の波", "最大 " + before.toFixed(1) + " m", limitOf(before, port.before), "前日の波が" + before.toFixed(1) + "mでうねりが残りやすい");
    if (ahead > 3) add("予報の確かさ", ahead + "日先", ahead > 7 ? 70 : port.far, "まだ" + ahead + "日先で予報が変わりやすい");

    const low = Math.min(...checks.map(c => c.limit));
    const score = Math.max(5, Math.min(base, low)); // 予報だけで0%とは言い切らない
    const bad = checks.filter(c => c.limit < 100 && c.label !== "予報の確かさ").sort((a, b) => a.limit - b.limit);
    const far = checks.find(c => c.label === "予報の確かさ");
    // 見通しの言葉は、画面に出す確度（補正があれば補正後）で選ぶ
    const tell = shown => {
      let why;
      if (bad.length && bad[0].limit <= base) why = bad.slice(0, 2).map(c => c.short).join("、") + "のため、" + (shown <= 35 ? "欠航の可能性が高い" : shown <= 65 ? "出船は微妙" : "少し下げている") + "。";
      else if (base < 70) why = "波（最大" + high.wave.toFixed(1) + "m）と風（最大" + windy.wind.toFixed(0) + "m/s）が重なり、出船しにくい。";
      else why = "波は最大" + high.wave.toFixed(1) + "m、風は最大" + windy.wind.toFixed(0) + "m/sで、中止につながる条件は少ない。";
      if (far) why += far.short + "。";
      if (!jma && ahead >= 0 && ahead <= 1) why += "気象庁の予報文は反映できていない。";
      return why;
    };
    return { score, rule: score, base, why: tell(score), tell, checks, span, high, windy, jma, ahead };
  }

  // ---- 実績による補正 ----
  // 計算式の確度を出発点に、全体の高め・低め、波、風の3つだけを実績に合わせる。
  // 記録が少ないうちは 0（補正なし）へ引き戻す力が強く、件数が増えるほど実績に近づく。
  const NEED = 5, UP = 30, DOWN = 40, PULL = [1.5, 2.5, 2.5];
  const logit = p => Math.log(p / (1 - p)), sigmoid = z => 1 / (1 + Math.exp(-z)), clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const start = score => logit(clamp(score / 100, 0.05, 0.95));
  const axes = (w, v) => [1, w - 1.5, (v - 8) / 4];
  function solve(A, b) { // 3元連立1次方程式
    const M = A.map((r, i) => r.concat(b[i]));
    for (let i = 0; i < 3; i++) {
      let k = i; for (let j = i + 1; j < 3; j++) if (Math.abs(M[j][i]) > Math.abs(M[k][i])) k = j;
      [M[i], M[k]] = [M[k], M[i]];
      for (let j = 0; j < 3; j++) if (j !== i) { const f = M[j][i] / M[i][i]; for (let c = i; c < 4; c++) M[j][c] -= f * M[i][c]; }
    }
    return M.map((r, i) => r[3] / r[i]);
  }
  // samples: 日ごとに1件 {s: 計算式の確度, w: 波の最大, v: 風の最大, y: 出船した割合 0〜1}
  function learn(samples) {
    const list = samples.filter(x => [x.s, x.w, x.v, x.y].every(Number.isFinite)), n = list.length;
    const yes = list.filter(x => x.y >= 0.5), no = list.filter(x => x.y < 0.5);
    const fit = { yes: yes.length, hitYes: yes.filter(x => x.s >= 50).length, no: no.length, hitNo: no.filter(x => x.s < 50).length };
    // 片方だけの実績では偏るので、出船と欠航の両方がそろうまで補正しない
    if (n < NEED || !yes.length || !no.length) return { n, on: false, ...fit };
    let q = [0, 0, 0];
    const X = list.map(x => axes(x.w, x.v)), z0 = list.map(x => start(x.s));
    for (let round = 0; round < 30; round++) {
      const g = q.map((v, i) => PULL[i] * v), H = PULL.map((p, i) => [0, 1, 2].map(j => (i === j ? p : 0)));
      list.forEach((x, k) => {
        const p = sigmoid(z0[k] + X[k].reduce((a, v, i) => a + v * q[i], 0));
        for (let i = 0; i < 3; i++) { g[i] += (p - x.y) * X[k][i]; for (let j = 0; j < 3; j++) H[i][j] += p * (1 - p) * X[k][i] * X[k][j]; }
      });
      const d = solve(H, g);
      q = q.map((v, i) => v - clamp(d[i], -1, 1));
      if (Math.max(...d.map(Math.abs)) < 1e-6) break;
    }
    const range = k => [Math.min(...list.map(x => x[k])), Math.max(...list.map(x => x[k]))];
    return { n, on: true, ...fit, q, w: range("w"), v: range("v"), up: Math.min(UP, 10 + 4 * no.length), down: Math.min(DOWN, 10 + 6 * yes.length) }; // 欠航が少ないうちは上げ幅、出船が少ないうちは下げ幅をせまくする
  }
  function adjust(model, score, w, v) {
    if (!model || !model.on) return score;
    const x = axes(clamp(w, model.w[0], model.w[1]), clamp(v, model.v[0], model.v[1])); // 記録のない荒れ方へは伸ばさない
    const p = 100 * sigmoid(start(score) + x.reduce((a, u, i) => a + u * model.q[i], 0));
    return clamp(Math.round(clamp(p, score - (model.down || DOWN), score + (model.up || UP)) / 5) * 5, 5, 95);
  }

  root.Shussen = { PORTS, FROM, TO, NEED, UP, DOWN, judge, learn, adjust, windName, half };
})(typeof globalThis !== "undefined" ? globalThis : this);
