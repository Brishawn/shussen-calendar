// GitHubの自動実行で数時間ごとに動く。各船の公開ページを読んで boats.json を作る
// 使い方: node tools/collect.mjs 前回のboats.json 書き出し先
// 翔和丸は、自動実行の機械によってサイトにつながらないので読まない（画面ではリンクだけ）
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import * as R from "./read.mjs";
import { fit, past } from "./model.mjs";

const [, , before, target] = process.argv, UA = "shussen-calendar (+https://github.com/Brishawn/shussen-calendar)";
const KOMARU = "https://calendar.google.com/calendar/ical/koji694%40gmail.com/public/basic.ics";
const KOUYUU = "https://docs.google.com/spreadsheets/d/e/2PACX-1vTx1aELH64y-7vpkgP5aAjsBjSJuPSEFp5PMf7KmLrt9DjNf6XQnn96I7VU-aNowYcUppzZ9z9yM-uT/pub?gid=0&single=true&output=csv";
const FUJI = "https://docs.google.com/spreadsheets/d/1-_G9vaJtyCS8r8tFDSqKL-RyEQOnPGsi2gRhQsZ14Zc";
const day = n => new Date(Date.now() + 9 * 3600000 + n * 86400000).toISOString().slice(0, 10), today = day(0), to = day(100);

async function page(url) {
  let r;
  for (let n = 1; ; n++) { // つながらないときは10秒おいて3回まで
    try { r = await fetch(url, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error("HTTP " + r.status); break; } catch (e) { if (n >= 3) throw e; await new Promise(f => setTimeout(f, 10000)); }
  }
  const b = Buffer.from(await r.arrayBuffer()), set = /charset=["']?([\w-]+)/i.exec((r.headers.get("content-type") || "") + " " + b.subarray(0, 3000).toString("latin1"));
  return new TextDecoder(set ? set[1] : "utf-8").decode(b);
}
const RULE = 2; // 釣果の見分け方を変えたら上げる。前の見分け方で残した分を捨てる
let old = {};
try { old = JSON.parse(readFileSync(before, "utf8")); } catch { /* 初回 */ }
if (old.rule !== RULE) old = { auto: old.auto, boats: old.boats, seen: old.seen, feat: old.feat };
const errors = {};
const read = async (name, f) => {
  try { const v = await f(); if (v && (Array.isArray(v) ? v.length : Object.keys(v).length)) return v; errors[name] = "中身なし"; } catch (e) { errors[name] = String(e.message || e).slice(0, 80); }
  return null;
};

// 予約状況
async function fuji() {
  const html = await page(FUJI + "/htmlview"), days = {};
  const tabs = [...html.matchAll(/name:\s*"([^"]+)"[^}]*?gid=(\d+)/g)].map(m => [R.halfOf(m[1]), m[2]]).filter(([n]) => /^\d{1,2}月$/.test(n));
  if (!tabs.length) throw new Error("月の表が見つからない");
  for (const [, gid] of tabs) R.readFuji(await page(FUJI + "/export?format=csv&gid=" + gid), today, to, days);
  return days;
}
const komaru = await read("komaru", async () => R.readIcs(await page(KOMARU), day(-120), to));
let go = null;
const later = d => d && Object.fromEntries(Object.entries(d).filter(([k]) => k >= today));
const boats = {
  komaru: later(komaru),
  fuji: await read("fuji", fuji),
  kaiou: await read("kaiou", async () => R.readKaiou(await page("https://kaioumaru2019.livedoor.blog/"), today, to)),
  kouyuu: await read("kouyuu", async () => { const k = R.readKouyuu(await page(KOUYUU), today, to); go = k.go; return k.days; }),
  fujin: await read("fujin", async () => R.readFujin(await page("https://reserve.castingnet.jp/ship01686.html"), today))
};

// 読めなかった船は、3日以内なら前回の分を使う。seen は最後に読めた時刻
const seen = Object.fromEntries(Object.entries(old.seen || {}).filter(([k]) => k in boats));
for (const k of Object.keys(boats)) {
  if (boats[k]) seen[k] = Date.now();
  else if (seen[k] && Date.now() - seen[k] < 3 * 86400000) boats[k] = later((old.boats || {})[k]) || null;
}

// 釣果。元のページから消えた日も残す（400日分まで）
// こうゆう丸は解説記事も多いので、書き出しが「お客様と…出港しました」のものだけを釣果とみなす
const real = x => /お客様/.test(x.body.slice(0, 110)) && /(出港|出船)しました|便でした/.test(x.body.slice(0, 110));
const feed = async url => R.readFeed(await page(url), today);
const fresh = {
  komaru: await read("釣果 komaru", () => feed("https://komaru694.hatenablog.com/rss")),
  fuji: await read("釣果 fuji", async () => (await feed("https://fujimaru227.blogspot.com/feeds/posts/default?max-results=80")).filter(x => !/キャスティング$|予約|お知らせ|休業/.test(x.title))),
  kouyuu: await read("釣果 kouyuu", async () => (await feed("https://blog2.kouyuu-ngt.com/feeds/posts/default?max-results=100")).filter(real)),
  kaiou: await read("釣果 kaiou", () => feed("https://kaioumaru2019.hatenablog.com/rss")),
  fujin: await read("釣果 fujin", async () => R.readFujinCatch(await page("https://www.chowari.jp/ship/01686/catch/")))
};
const caught = {};
for (const k of Object.keys(fresh)) {
  const now = (fresh[k] || []).map(({ date, title, text, url }) => ({ date, title, text, url })), key = x => x.date + "|" + x.url, have = new Set(now.map(key));
  const all = now.concat(((old.caught || {})[k] || []).filter(x => !have.has(key(x)))).filter(x => x.date >= day(-400) && x.date <= today).sort((a, b) => (a.date < b.date ? 1 : -1));
  caught[k] = all.length ? all.slice(0, 150) : null;
}

// こうゆう丸の出港可否。前日の予定は当日の判断で上書きされる
const auto = Object.fromEntries(Object.entries({ ...(old.auto || {}), ...(go || {}) }).filter(([k]) => k >= day(-400) && k <= day(1)).sort());

// 子丸: 満席か貸切だったのに2日たっても釣果が出ない日は「出ていない」とみなす。釣果を読めた範囲の日だけ
const idle = new Set(old.idle || []), list = fresh.komaru && caught.komaru, first = list && list[list.length - 1].date;
if (komaru && list) for (const [k, b] of Object.entries(komaru)) if (k <= day(-2) && k >= first) { if (/^(満|貸切)$/.test(b.mark) && !list.some(x => x.date === k)) idle.add(k); else idle.delete(k); }

// 実績による補正。過去の予報は400日分まで残す
const feat = {}, models = {};
for (const key of ["noh", "yaizu"]) {
  const now = await read("過去の予報 " + key, () => past(key, async u => JSON.parse(await page(u)), today));
  feat[key] = Object.fromEntries(Object.entries({ ...((old.feat || {})[key] || {}), ...(now || {}) }).filter(([k]) => k >= day(-400)).sort());
  models[key] = fit(key, feat[key], { caught, auto, idle });
}
// 決まった結果（ページの outcome と同じ順番）。今日と明日以降の分だけ
const fishOn = (key, d) => (key === "noh" ? ["komaru", "fuji", "kouyuu", "kaiou"] : ["fujin"]).some(k => (caught[k] || []).some(x => x.date === d));
const done = { noh: {}, yaizu: {} };
for (let n = 0; n < 10; n++) { const d = day(n); for (const key of ["noh", "yaizu"]) { const v = n === 0 && fishOn(key, d) ? "出船" : key === "noh" && auto[d] === "no" ? "欠航" : key === "noh" && n === 0 && auto[d] === "yes" ? "出船" : ""; if (v) done[key][d] = v; } }
const mark = b => (b.mark === "空" ? "空" + b.seats : b.mark === "募集" ? "空" : b.mark || "予約");
const book = Object.fromEntries([["noh", "komaru"], ["yaizu", "fujin"]].map(([key, k]) => [key, Object.fromEntries(Object.entries(boats[k] || {}).filter(([d]) => d >= today && d <= day(9)).map(([d, b]) => [d, mark(b)]))]));
// ウィジェット用の小さいファイル。no: 今日以降で、こうゆう丸が出港しないと決めた日、book: 子丸と風神丸の予約
writeFileSync(join(dirname(target), "model.json"), JSON.stringify({ at: Date.now(), models, no: Object.keys(auto).filter(k => k >= today && auto[k] === "no"), done, book }) + "\n");

writeFileSync(target, JSON.stringify({ models, feat, rule: RULE, at: Date.now(), boats, caught, auto, idle: [...idle].filter(k => k >= day(-400)).sort(), seen, errors }) + "\n");
const n = v => (v ? (Array.isArray(v) ? v.length : Object.keys(v).length) : "読めず");
console.log("予約", Object.entries(boats).map(([k, v]) => k + ":" + n(v)).join(" "), "\n釣果", Object.entries(fresh).map(([k, v]) => k + ":" + n(v)).join(" "), "\n可否", n(auto), "子丸の出ていない日", idle.size, "\n補正", JSON.stringify(models), "\n", errors);
