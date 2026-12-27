// 実績による補正の値を作る。カレンダーのページとウィジェットの両方が、同じ値を読む
import { createRequire } from "node:module";
createRequire(import.meta.url)("../score.js");
const { PORTS, judge, learn } = globalThis.Shussen;
const CREW = { noh: ["komaru", "fuji", "kouyuu", "kaiou"], yaizu: ["fujin", "kaikou", "kouei"] }; // 釣果で「出船」とみなす船

// 過去3か月の予報から、日ごとの {s: 計算式の確度, w: 波の最大, v: 風の最大} を出す
export async function past(key, json, today) {
  const p = PORTS[key], tail = "?latitude=" + p.lat + "&longitude=" + p.lon + "&past_days=92&forecast_days=1&timezone=Asia%2FTokyo&hourly=";
  const sea = (await json("https://marine-api.open-meteo.com/v1/marine" + tail + "wave_height")).hourly, air = (await json("https://api.open-meteo.com/v1/forecast" + tail + "wind_speed_10m,wind_direction_10m&wind_speed_unit=ms")).hourly;
  const wave = Object.fromEntries(sea.time.map((t, i) => [t, sea.wave_height[i]])), days = {}, out = {};
  air.time.forEach((t, i) => { (days[t.slice(0, 10)] ||= []).push({ hour: Number(t.slice(11, 13)), wave: wave[t] ?? null, wind: air.wind_speed_10m[i], dir: air.wind_direction_10m[i] }); });
  const list = Object.keys(days).sort();
  list.forEach((d, i) => {
    if (!i || d >= today) return;
    const prev = days[list[i - 1]].map(h => h.wave).filter(v => v != null), r = judge(p, days[d], prev.length ? Math.max(...prev) : null, null, 0);
    if (r) out[d] = { s: r.score, w: r.high.wave, v: r.windy.wind };
  });
  return out;
}

// 順番はページと同じ: 釣果 → 子丸の予約と釣果 → こうゆう丸の出港可否
export function fit(key, feat, { caught, auto, idle, idleY = new Set(), outY = [] }) {
  const fish = new Set(CREW[key].flatMap(k => (caught[k] || []).map(x => x.date)).concat(key === "yaizu" ? outY : []));
  return learn(Object.entries(feat).map(([d, f]) => {
    const y = fish.has(d) ? 1 : key !== "noh" ? (idleY.has(d) ? 0 : null) : idle.has(d) || auto[d] === "no" ? 0 : auto[d] === "yes" ? 1 : null;
    return y === null ? {} : { ...f, y };
  }));
}
