(function () {
  "use strict";
  const { PORTS, NEED, UP, DOWN, judge, learn, adjust, windName, half } = Shussen;
  const KEYS = Object.keys(PORTS), WEEK = ["日", "月", "火", "水", "木", "金", "土"], CACHE = "shussen-v1", FRESH = 30 * 60000;
  const $ = id => document.getElementById(id);
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };

  // 日付は日本時間の "YYYY-MM-DD" で扱う
  const jst = ms => new Date(ms + 9 * 3600000).toISOString();
  const today = () => jst(Date.now()).slice(0, 10);
  const shift = (date, n) => new Date(Date.parse(date + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);
  const between = (a, b) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);
  const weekday = date => new Date(date + "T00:00:00Z").getUTCDay();
  const title = date => Number(date.slice(5, 7)) + "月" + Number(date.slice(8)) + "日（" + WEEK[weekday(date)] + "）";
  const band = score => (score >= 70 ? "good" : score >= 40 ? "fair" : "poor");
  const word = r => (r.score >= 70 ? "出そう" : r.score >= 40 ? "微妙" : "厳しい");

  const load = (key, other) => { try { return JSON.parse(localStorage.getItem(key)) ?? other; } catch (e) { return other; } };
  const save = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* 保存できなくても表示はできる */ } };
  const SAMPLE = !!window.SHUSSEN_SAMPLE, PRE = SAMPLE ? "shussen-sample-" : "shussen-", API = SAMPLE ? "" : (window.SHUSSEN_API || "");
  let raw = SAMPLE ? null : load(CACHE, null), days = {}, open = null, busy = false;

  // ---- 出船の記録 ---- mine: この端末の記録、wait: まだ送れていない分、team: 全員分、snaps: 前日までの予報の控え
  let mine = load(PRE + "mine", {}), wait = load(PRE + "wait", {}), team = API ? load(PRE + "team", []) : [], snaps = load(PRE + "snaps", {}), code = load(PRE + "code", ""), booked = SAMPLE ? window.SHUSSEN_SAMPLE.booked : API ? load(PRE + "boats", null) : null, caught = SAMPLE ? window.SHUSSEN_SAMPLE.caught : API ? load(PRE + "caught", null) : null, long = false, back = 0, old = null, models = {}, note = "";
  let me = load(PRE + "id", "");
  if (!me) { me = Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, "0")).join(""); save(PRE + "id", me); }
  const idOf = (key, date) => key + "|" + date;
  // 天候ではないと分かる理由の欠航は、学習に使わない
  const OTHER = /人数|人が集|集まら|予約(が)?(な|無|少)|定休|休業|都合|故障|整備|点検|船検|体調|エンジン|ドック/;
  // 1日の記録を数える。この端末の分は手元の記録を正とする
  function votes(key, date) {
    const row = team.find(x => x.port === key && x.date === date), own = mine[idOf(key, date)], v = { yes: row ? row.yes : 0, no: row ? row.no : 0, f: row && row.f, reasons: (row && row.reasons || []).slice() };
    if (own) { v[own.result]++; if (own.result === "no") v.reasons.push(own.reason || ""); if (!v.f) v.f = own.f; }
    v.skip = v.reasons.filter(s => OTHER.test(s)).length;
    v.auto = row && row.auto || "";
    v.fish = date <= today() && wentOut(date, key);
    return v;
  }
  // 人の記録を優先し、なければ釣果、こうゆう丸の出港可否の順に使う。明日以降の「出港〇」は予定なので結果にしない
  const outcome = (v, date) => (v.yes > v.no ? "出船" : v.no > v.yes ? "欠航" : v.yes ? "" : v.fish ? "出船" : v.auto === "no" ? "欠航" : v.auto === "yes" && date <= today() ? "出船" : "");
  // 学習に使う1日分。仲間の記録 → 釣果（あれば出船） → こうゆう丸の出港可否 の順に優先する
  const truth = v => { const n = v.yes + v.no - v.skip; return n ? v.yes / n : v.yes || v.no ? null : v.fish ? 1 : v.auto ? (v.auto === "yes" ? 1 : 0) : null; };
  function train() {
    for (const key of KEYS) {
      const dates = new Set([...team.filter(x => x.port === key).map(x => x.date), ...Object.keys(mine).filter(k => k.startsWith(key + "|")).map(k => k.split("|")[1]), ...CREW[key].flatMap(([id]) => (caught && caught.boats[id] || []).map(x => x.date))]);
      models[key] = learn([...dates].filter(d => d <= today()).map(d => { const v = votes(key, d), f = v.f || snaps[idOf(key, d)], y = truth(v); return f && y !== null ? { ...f, y } : {}; }));
    }
  }
  async function call(body) {
    const r = await fetch(API, { method: "POST", body: JSON.stringify({ code, id: me, ...body }) }), j = await r.json();
    if (!j.ok) throw new Error(j.error || "error");
    return j;
  }
  // 子丸の予約状況（記録用スクリプトが、子丸の公開カレンダーから読む）
  const MAIN = {
    noh: { id: "komaru", name: "子丸", url: "https://komaru694.jimdofree.com/%E4%BA%88%E7%B4%84-%E4%BA%88%E7%B4%84%E7%8A%B6%E6%B3%81/", say: "欠航になっても予約の表示は変わらないことがあります。" },
    yaizu: { id: "fujin", name: "風神丸", url: "https://reserve.castingnet.jp/ship01686.html", say: "予約サイトの表示です。実際の空きは船宿に確かめてください。" }
  };
  const bookOf = (key, date) => { const all = booked && booked.boats[MAIN[key].id]; return (all && all[date]) || null; };
  // 能生のほかの船。read のある船は日ごとに読む。ないものは予約ページへのリンクだけ
  const FLEET = [
    { name: "ふじ丸", read: "fuji", url: "https://fujimaru227.wixsite.com/mysite" },
    { name: "翔和丸", read: "shouwa", url: "https://shouwamaru.1my.jp/" },
    { name: "海皇丸", read: "kaiou", url: "https://kaioumaru2019.livedoor.blog/" },
    { name: "こうゆう丸", read: "kouyuu", url: "https://kouyuu-ngt.com/yoyaku_jyoukyou.html", say: "予約ページで確認" },
    { name: "金栄丸", url: "https://www.kineimaru.com/", say: "予約ページで確認" },
    { name: "日吉丸", url: "https://papaco2.wixsite.com/papacom/about_us", say: "公開なし（電話で確認）" }
  ];
  const CREW = {
    noh: [["komaru", "子丸"], ["fuji", "ふじ丸"], ["kouyuu", "こうゆう丸"], ["shouwa", "翔和丸"], ["kaiou", "海皇丸"]],
    yaizu: [["fujin", "風神丸"]]
  };
  const catchRow = (name, x) => {
    const li = el("li"), top = el("div", "ctop"), words = [x.title, x.text].filter(Boolean);
    top.append(el("b", "", name));
    if (/^https:/.test(x.url)) top.append(anchor("くわしく", x.url));
    li.append(top); if (words[0]) li.append(el("div", "", words[0])); if (words[1]) li.append(el("div", "ctext", words[1]));
    return li;
  };
  // 釣果: 開いた日のものだけを出す。これからの日には出さない
  function catchBox(date, key) {
    if (date > today()) return [];
    const n = el("div", "komaru catch");
    n.append(el("h3", "", "この日の釣果"));
    if (!caught) { n.append(el("p", "note", "合言葉を入れると、各船の釣果が出ます。")); return [n]; }
    const list = CREW[key].map(([id, name]) => ({ name, all: caught.boats[id], day: (caught.boats[id] || []).filter(x => x.date === date) }));
    const rows = list.flatMap(b => b.day.map(x => catchRow(b.name, x))), none = list.filter(b => b.all && !b.day.length).map(b => b.name), lost = list.filter(b => !b.all).map(b => b.name);
    if (rows.length) { const u = el("ul"); u.append(...rows); n.append(u); }
    if (none.length) n.append(el("p", "note", (rows.length ? "この日の釣果なし: " : "この日の釣果は出ていません: ") + none.join("、")));
    if (lost.length) n.append(el("p", "note", "釣果を読み取れず: " + lost.join("、")));
    return [n];
  }
  const wentOut = (date, key) => !!caught && CREW[key].some(([id]) => (caught.boats[id] || []).some(x => x.date === date));
  const anchor = (text, url) => { const n = el("a", "", text); n.href = url; n.target = "_blank"; n.rel = "noopener"; return n; };
  const bookShort = b => (b.mark === "空" ? "空" + b.seats : b.mark === "募集" ? "空" : b.mark || "予約");
  const bookLong = b => ({ 空: "空き " + b.seats + "席", 満: "満席", 受付: "受付中", 貸切: "貸切", 休: "休業日", 募集: "空きあり" }[b.mark] || "未定");
  async function bookings() {
    if (!API || !code) return;
    if (!caught || Date.now() - caught.at > 3600000) call({ action: "catch" }).then(j => { caught = { at: j.at, boats: j.boats }; save(PRE + "caught", caught); compute(); draw(); method(); if (!load(PRE + "seeded", 0)) loadOld(); if (open) detail(open.date, open.key); }).catch(() => { /* 前回の分を使う */ });
    if (booked && Date.now() - booked.at < 15 * 60000) return;
    try { const j = await call({ action: "booking" }); booked = { at: j.at, boats: j.boats }; save(PRE + "boats", booked); } catch (e) { /* 前回の分を使う */ }
  }
  async function sync() {
    if (!API) { note = "記録はこの端末にだけ保存しています。"; return; }
    if (!code) { note = "合言葉を入れると、仲間と記録を共有できます。"; return; }
    try {
      for (const k of Object.keys(wait)) { const [port, date] = k.split("|"), sent = JSON.stringify(wait[k]); await call({ action: "save", port, date, ...wait[k] }); if (JSON.stringify(wait[k]) === sent) delete wait[k]; save(PRE + "wait", wait); }
      team = (await call({ action: "list" })).rows; save(PRE + "team", team);
      note = "仲間と共有しています。";
      for (const x of team) if (x.auto && !x.f && x.date <= today() && snaps[idOf(x.port, x.date)]) { x.f = snaps[idOf(x.port, x.date)]; await call({ action: "feature", date: x.date, f: x.f }); }
    } catch (e) { note = e.message === "code" ? "合言葉が違います。" : "記録を同期できませんでした。次に開いたときに送ります。"; }
  }
  async function vote(date, key, result) {
    const k = idOf(key, date), r = (days[date] || {})[key], off = mine[k] && mine[k].result === result;
    if (off) delete mine[k]; else mine[k] = { result, f: r ? r.f : snaps[k] };
    wait[k] = off ? { result: "none" } : mine[k];
    await keep(date, key);
  }
  async function explain(date, key, text) {
    const k = idOf(key, date);
    if (!mine[k] || mine[k].result !== "no") return;
    mine[k] = { ...mine[k], reason: text.trim().slice(0, 100) };
    wait[k] = mine[k];
    if (document.activeElement) document.activeElement.blur();
    await keep(date, key);
  }
  async function keep(date, key) {
    save(PRE + "mine", mine); save(PRE + "wait", wait);
    compute(); detail(date, key);
    await sync(); compute(); draw(); method(); if (open) detail(open.date, open.key);
  }

  const get = async url => { const r = await fetch(url); if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); };
  // 遡ったときだけ、過去3か月の波と風を取る（端末には保存しない）
  async function loadOld() {
    if (old || SAMPLE) return;
    old = {};
    const got = await Promise.all(KEYS.map(k => loadPort(k, 92, 1).catch(() => null)));
    if (!got.some(Boolean)) { old = null; return; }
    KEYS.forEach((k, i) => { old[k] = got[i] ? got[i].hours : []; });
    compute(); compute(); draw(); method(); // 1回目で過去の予報を控え、2回目で学習に使う
    save(PRE + "seeded", 1);
  }
  async function loadPort(key, past = 7, ahead = 16) {
    const p = PORTS[key], tail = "?latitude=" + p.lat + "&longitude=" + p.lon + "&past_days=" + past + "&forecast_days=" + ahead + "&timezone=Asia%2FTokyo&hourly=";
    const [sea, air, jma] = await Promise.all([
      get("https://marine-api.open-meteo.com/v1/marine" + tail + "wave_height,wave_period"),
      get("https://api.open-meteo.com/v1/forecast" + tail + "wind_speed_10m,wind_direction_10m,wind_gusts_10m&wind_speed_unit=ms"),
      past > 7 ? null : get("https://www.jma.go.jp/bosai/forecast/data/forecast/" + p.office + ".json").catch(() => null)
    ]);
    const at = {};
    sea.hourly.time.forEach((t, i) => { at[t] = { wave: sea.hourly.wave_height[i], period: sea.hourly.wave_period[i] }; });
    const hours = air.hourly.time.map((t, i) => [t, (at[t] || {}).wave ?? null, (at[t] || {}).period ?? null, air.hourly.wind_speed_10m[i], air.hourly.wind_direction_10m[i], air.hourly.wind_gusts_10m[i]]);
    const series = jma && jma[0] && jma[0].timeSeries && jma[0].timeSeries[0], area = series && series.areas.find(a => a.area.name.startsWith(p.area)), office = {};
    if (area) series.timeDefines.forEach((t, i) => { office[jst(Date.parse(t)).slice(0, 10)] = { wave: half((area.waves || [])[i]), wind: half((area.winds || [])[i]), sky: half((area.weathers || [])[i]) }; });
    return { hours, office, issued: jma && jma[0] ? jma[0].reportDatetime : null };
  }

  function compute() {
    days = {};
    train();
    if (!raw) return;
    const now = today(), hour = Number(jst(Date.now()).slice(11, 13));
    for (const key of KEYS) {
      const data = raw.ports[key], byDay = {};
      if (!data) continue;
      const since = data.hours.length ? data.hours[0][0] : "9";
      for (const [t, wave, period, wind, dir, gust] of (old && old[key] || []).filter(h => h[0] < since).concat(data.hours)) (byDay[t.slice(0, 10)] = byDay[t.slice(0, 10)] || []).push({ hour: Number(t.slice(11, 13)), wave, period, wind, dir, gust });
      for (const date of Object.keys(byDay)) {
        if (date < shift(now, old ? -91 : -6)) continue;
        const prev = (byDay[shift(date, -1)] || []).map(h => h.wave).filter(v => v != null);
        const r = judge(PORTS[key], byDay[date], prev.length ? Math.max(...prev) : null, data.office[date] || null, between(now, date));
        if (!r) continue;
        // 学習には「出船前の予報」を使う。当日4時より前に見た最後の予報を控えておく
        const k = idOf(key, date), seen = { s: r.rule, w: r.high.wave, v: r.windy.wind };
        if (date > now || (date === now && hour < 4) || !snaps[k]) if (date <= shift(now, 2)) snaps[k] = seen;
        r.f = snaps[k] || seen;
        if (date < now) r.rule = r.f.s;
        r.score = adjust(models[key], r.rule, r.high.wave, r.windy.wind);
        if (r.score !== r.rule) r.why += "過去の記録をもとに、計算式の" + r.rule + "%を" + r.score + "%に補正した。";
        r.votes = votes(key, date); r.result = outcome(r.votes, date); r.past = date < now;
        (days[date] = days[date] || {})[key] = r;
      }
    }
    for (const k of Object.keys(snaps)) if (k.split("|")[1] < shift(now, -120)) delete snaps[k];
    save(PRE + "snaps", snaps);
  }

  async function refresh(force) {
    if (busy || (!force && raw && Date.now() - raw.at < FRESH)) return;
    busy = true; status();
    let failed = false;
    if (window.SHUSSEN_SAMPLE) raw = window.SHUSSEN_SAMPLE;
    else {
      const got = await Promise.all(KEYS.map(k => loadPort(k).catch(() => null)));
      failed = got.some(g => !g);
      if (got.some(Boolean)) {
        raw = { at: failed && raw ? raw.at : Date.now(), ports: Object.fromEntries(KEYS.map((k, i) => [k, got[i] || (raw && raw.ports[k]) || null])) };
        save(CACHE, raw);
      }
    }
    await bookings(); await sync();
    busy = false;
    compute(); draw(); status(failed); method();
    if (open) detail(open.date, open.key);
  }

  function status(failed) {
    const box = $("status"), stamp = raw ? jst(raw.at) : "";
    const when = raw ? Number(stamp.slice(5, 7)) + "/" + Number(stamp.slice(8, 10)) + " " + stamp.slice(11, 16) : "";
    box.textContent = busy ? "予報を取得しています…" : window.SHUSSEN_SAMPLE ? "見本データを表示中（実際の予報ではありません）" : failed ? (raw ? "一部の予報を取得できませんでした。" + when + " のデータを含みます" : "予報を取得できませんでした。通信を確かめて、更新を押してください") : raw ? when + " 時点の予報" + (KEYS.some(k => raw.ports[k] && !raw.ports[k].issued) ? "（気象庁の予報文は取得できず）" : "") : "";
    $("reload").disabled = busy;
  }

  function draw() {
    // 3日前を含む週の日曜から、予報のある週の土曜まで（最低3週）
    const now = today(), last = Object.keys(days).sort().pop() || now, grid = $("grid"), home = shift(now, -3 - weekday(shift(now, -3))), start = shift(home, -7 * back);
    const ahead = booked && booked.boats.komaru ? Object.keys(booked.boats.komaru).sort().pop() || last : last, short = Math.max(21, Math.ceil((between(start, last) + 1) / 7) * 7), full = Math.max(short, Math.ceil((between(start, ahead) + 1) / 7) * 7), total = long ? full : short, eldest = [shift(now, SAMPLE ? 0 : -91), ...Object.values(caught && caught.boats || {}).filter(Boolean).map(l => l[l.length - 1].date)].sort()[0], end = shift(start, total - 1);
    const y = d => Number(d.slice(0, 4)), m = d => Number(d.slice(5, 7));
    $("month").textContent = y(start) + "年" + m(start) + "月" + (end.slice(0, 7) === start.slice(0, 7) ? "" : "〜" + (y(end) === y(start) ? "" : y(end) + "年") + m(end) + "月");
    $("older").hidden = start <= eldest; $("home").hidden = !back;
    $("more").hidden = full === short; $("more").textContent = long ? "予約状況を3週間分に戻す" : "予約状況をもっと先まで見る";
    $("bookkey").hidden = !(booked && (booked.boats.komaru || booked.boats.fujin));
    grid.replaceChildren();
    WEEK.forEach((w, i) => grid.append(el("div", "dow d" + i, w)));
    for (let i = 0; i < total; i++) {
      const date = shift(start, i), n = Number(date.slice(8)), cell = el("div", "cell" + (date === now ? " today" : "") + (date < now ? " past" : ""));
      cell.append(el("div", "num d" + weekday(date), n === 1 || i === 0 ? m(date) + "/" + n : n));
      for (const key of KEYS) {
        const r = days[date] && days[date][key], k = date >= now ? bookOf(key, date) : null;
        const fish = date <= now && wentOut(date, key), done = r ? r.result : date <= now ? outcome(votes(key, date), date) : "";
        if (!r && !k && !fish && !done) { cell.append(el("div", "none", date >= now ? "–" : "")); continue; }
        const b = el("button", "chip " + (done ? (done === "出船" ? "good" : "poor") : !r ? "later" : band(r.score) + (r && r.past && !done ? (date > shift(now, -7) ? " ask" : " later") : ""))), line = el("span", "line");
        b.type = "button";
        line.append(el("span", "mark " + key, PORTS[key].mark), el("span", "pct" + (done ? " known" : ""), done || (r ? String(r.score) : "–")));
        if (r && !done) line.lastChild.append(el("small", "", "%"));
        b.append(line);
        if (k) b.append(el("span", "book" + (k.mark === "空" || k.mark === "募集" || k.mark === "受付" ? " free" : ""), bookShort(k)));
        if (fish && !k) b.append(el("span", "book", "釣果"));
        b.setAttribute("aria-label", title(date) + " " + PORTS[key].name + " " + (done ? done + "の実績あり" : r ? "出船確度 " + r.score + "パーセント" : "予報待ち") + (fish ? "、釣果あり" : "") + (k ? "、" + MAIN[key].name + " " + bookLong(k) : "") + "。" + (r && r.past && !r.result ? "結果の記録と詳細" : "詳細を見る"));
        if (open && open.date === date && open.key === key) b.setAttribute("aria-current", "true");
        b.addEventListener("click", () => detail(date, key, b));
        cell.append(b);
      }
      grid.append(cell);
    }
  }

  function detail(date, key, from) {
    const r = days[date] && days[date][key], k = date >= today() ? bookOf(key, date) : null;
    if (!r && !k && !(date <= today() && outcome(votes(key, date), date))) return;
    const p = PORTS[key], box = $("body"), first = !open, field = $("reason"), typed = field && open && open.date === date && open.key === key ? { value: field.value, on: document.activeElement === field } : null; // 書きかけの理由を残す
    open = { date, key };
    box.replaceChildren();
    const tabs = el("div", "tabs");
    KEYS.forEach(k => {
      const other = (days[date] || {})[k], res = date <= shift(today(), 1) ? outcome(votes(k, date), date) : "", b = el("button", "tab " + k, PORTS[k].name + (res ? " " + res : other ? " " + other.score + "%" : ""));
      b.type = "button"; b.disabled = !other && !res && k !== key; b.setAttribute("aria-pressed", String(k === key));
      b.addEventListener("click", () => detail(date, k));
      tabs.append(b);
    });
    const booking = () => {
      if (!booked || date < today()) return;
      one(); if (key === "noh") fleet();
    };
    const fleet = () => {
      const n = el("div", "komaru"), list = el("ul", "fleet");
      n.append(el("h3", "", "能生のほかの船"));
      FLEET.forEach(f => {
        const all = f.read && booked.boats[f.read], b = all && all[date], li = el("li");
        li.append(anchor(f.name, f.url), el("span", "state" + (b && (b.mark === "空" || b.mark === "募集") ? " free" : ""), (f.say && !all) ? f.say : (!all ? "読み取れず" : b ? bookLong(b) : "記載なし")), el("span", "what", b ? b.what : ""));
        list.append(li);
      });
      n.append(list); box.append(n);
    };
    const one = () => {
      if (!k) return;
      const n = el("div", "komaru"), link = anchor(MAIN[key].name + "の予約ページ", MAIN[key].url);
      n.append(el("h3", "", MAIN[key].name + "の予約: " + bookLong(k)));
      if (k.what) n.append(el("p", "", "釣りもの: " + k.what));
      const s = jst(booked.at), p2 = el("p", "note", Number(s.slice(5, 7)) + "/" + Number(s.slice(8, 10)) + " " + s.slice(11, 16) + " 時点。" + MAIN[key].say);
      p2.append(link); n.append(p2); box.append(n);
    };
    const rating = () => {
      const now = today(), v = votes(key, date);
      if (date > shift(now, 1)) return;
      const rate = el("div", "rate"), pair = el("div", "pair"), own = mine[idOf(key, date)];
      rate.append(el("h3", "", date > now ? "もう欠航が決まりましたか？" : "実際はどうでしたか？"));
      [["yes", "出船"], ["no", "欠航"]].forEach(([w, s]) => {
        const b = el("button", "vote " + w, s); b.type = "button"; b.disabled = w === "yes" && date > now;
        b.setAttribute("aria-pressed", String(!!own && own.result === w));
        b.addEventListener("click", () => vote(date, key, w));
        pair.append(b);
      });
      rate.append(pair);
      if (v.fish && !v.yes && !v.no) rate.append(el("p", "said", "釣果が出ているので「出船」として扱っています。違うときは押して直せます。"));
      if (own && own.result === "no") {
        const f = el("form", "reason"), lab = el("label", "", "欠航の理由（書かなくても大丈夫です）"), row = el("div", "row"), input = el("input"), ok = el("button", "", "保存");
        lab.htmlFor = input.id = "reason"; input.maxLength = 100; input.placeholder = "例: 波が高い、人数不足"; input.autocomplete = "off"; input.value = typed ? typed.value : own.reason || "";
        ok.type = "submit"; row.append(input, ok); f.append(lab, row);
        f.addEventListener("submit", e => { e.preventDefault(); explain(date, key, input.value); });
        rate.append(f);
      }
      if (v.auto) rate.append(el("p", "said", "こうゆう丸の出港可否: " + (v.auto === "yes" ? "〇" : "×") + "（自動）"));
      const said = v.reasons.filter(Boolean);
      if (said.length) rate.append(el("p", "said", "理由: " + [...new Set(said)].join("／")));
      rate.append(el("p", "note", (v.yes + v.no ? "記録: 出船 " + v.yes + "人、欠航 " + v.no + "人。もう一度押すと取り消せます。" : "") + (v.skip ? "天候以外の欠航は学習に使いません。" : "") + note));
      box.append(rate);
    };
    if (!r) { box.append(tabs, ...catchBox(date, key), el("p", "why", date < today() ? (SAMPLE ? "見本では、過去の日の波・風と確度を出していません。" : "この日の波と風の記録はありません。") : "この日の波の予報はまだ出ていません。")); $("when").textContent = title(date); booking(); rating(); return show(); }
    const hero = el("div", "hero " + band(r.score)), num = el("div", "big", String(r.score));
    num.append(el("small", "", "%"));
    hero.append(num, el("div", "word", r.result ? "実績: " + r.result : r.past ? "予報からの確度" : word(r)));
    $("when").textContent = title(date);
    box.append(tabs, ...catchBox(date, key), el("p", "place", p.place + "・4〜14時"), hero, el("p", "why", r.why));
    booking();
    rating();

    box.append(el("h3", "", "判断に使った条件"));
    const list = el("ul", "checks");
    r.checks.forEach(c => {
      const li = el("li", c.limit >= 100 ? "ok" : c.limit > 65 ? "mild" : "ng");
      li.append(el("span", "name", c.label), el("span", "val", c.value), el("span", "lim", c.limit >= 100 ? "問題なし" : "上限 " + c.limit + "%"));
      list.append(li);
    });
    if (r.score !== r.rule) {
      const li = el("li", r.score > r.rule ? "ok" : "ng");
      li.append(el("span", "name", "実績による補正（" + models[key].n + "日分）"), el("span", "val", "計算式 " + r.rule + "% → " + r.score + "%"), el("span", "lim", (r.score > r.rule ? "+" : "−") + Math.abs(r.score - r.rule)));
      list.append(li);
    }
    box.append(list, el("p", "note", "計算式の確度は、いちばん低い上限を超えません。"));

    box.append(el("h3", "", "時間ごとの波と風"));
    const table = el("table"), head = el("tr"), body = el("tbody"), peak = Math.max(2, ...r.span.map(h => h.wave));
    ["時刻", "波", "周期", "風", "突風"].forEach(s => { const th = el("th", "", s); th.scope = "col"; head.append(th); });
    r.span.forEach(h => {
      const tr = el("tr"), wave = el("td", "wave"), bar = el("i"), wind = el("td", "wind");
      bar.style.width = Math.round(h.wave / peak * 100) + "%";
      wave.append(el("span", "", h.wave.toFixed(1) + " m"), bar);
      const arrow = el("b", "", "↓"); arrow.style.transform = "rotate(" + (h.dir || 0) + "deg)"; arrow.setAttribute("aria-hidden", "true");
      wind.append(arrow, el("span", "", windName(h.dir) + " " + Math.round(h.wind) + " m/s"));
      tr.append(el("td", "", h.hour + "時"), wave, el("td", "", h.period == null ? "–" : Math.round(h.period) + " 秒"), wind, el("td", "", h.gust == null ? "–" : Math.round(h.gust) + " m/s"));
      body.append(tr);
    });
    const thead = el("thead"); thead.append(head); table.append(thead, body);
    box.append(table, el("p", "note", "矢印は風が吹いていく向き。"));

    box.append(el("h3", "", "気象庁の予報文"));
    if (r.jma) {
      const dl = el("dl");
      [["天気", r.jma.sky], ["風", r.jma.wind], ["波", r.jma.wave]].forEach(([a, b]) => { if (b) dl.append(el("dt", "", a), el("dd", "", b)); });
      box.append(dl);
    } else box.append(el("p", "note", "この日の予報文はまだ発表されていないか、取得できていません。"));

    show();
    function show() {
    document.querySelectorAll(".chip[aria-current]").forEach(b => b.removeAttribute("aria-current"));
    draw();
    const panel = $("panel");
    panel.classList.add("open"); document.body.classList.add("sheet"); if (from || first) panel.scrollTop = 0;
    if (typed && typed.on && $("reason")) $("reason").focus({ preventScroll: true });
    if (from || first) $("close").focus({ preventScroll: true });
    }
  }

  function close() {
    const was = open;
    open = null;
    $("panel").classList.remove("open"); document.body.classList.remove("sheet");
    $("when").textContent = "確度の詳細";
    $("body").replaceChildren(el("p", "hint", "カレンダーの確度を押すと、根拠と波・風の詳細がここに出ます。"));
    draw();
    if (was) { const b = [...document.querySelectorAll(".chip")].find(x => x.getAttribute("aria-label").startsWith(title(was.date) + " " + PORTS[was.key].name)); if (b) b.focus({ preventScroll: true }); }
  }

  // 判定のしかた。表は score.js の基準からそのまま作る
  function method() {
    const box = $("rules"), row = (tag, cells) => { const tr = el("tr"); cells.forEach(c => tr.append(el(tag, "", c))); return tr; };
    const steps = (list, unit) => list.length ? list.slice().reverse().map(([v, p]) => v + unit + "以上: " + p + "%").join("\n") : "使わない";
    const table = el("table", "ruletable"), tb = el("tbody"), th = el("thead"), P = KEYS.map(k => PORTS[k]);
    th.append(row("th", ["条件", ...P.map(p => p.name + "の上限")]));
    tb.append(row("td", ["波の高さ（4〜14時の最大）", ...P.map(p => steps(p.near, "m"))]), row("td", ["風の強さ（同）", ...P.map(p => steps(p.wind, "m/s"))]),
      row("td", ["西〜北〜北東の風（同）", ...P.map(p => steps(p.onshore, "m/s"))]), row("td", ["気象庁の波", ...P.map(p => steps(p.jma, "m"))]),
      row("td", ["気象庁の海上の風", ...P.map(p => "やや強い: " + p.sea.fresh + "%\n強い: " + p.sea.strong + "%\n非常に強い: " + p.sea.fierce + "%")]),
      row("td", ["雷の予報", ...P.map(p => p.thunder + "%")]), row("td", ["前日の波（うねり）", ...P.map(p => steps(p.before, "m"))]), row("td", ["4日以上先", ...P.map(p => p.far + "%（8日以上先は70%）")]));
    table.append(th, tb);
const say = x => (x.on ? "補正に反映中" : x.n < NEED ? "あと" + (NEED - x.n) + "日分で反映" : x.no ? "出船の実績が入ると反映" : "欠航の実績が入ると反映");
    const learned = el("div");
    KEYS.forEach(k => {
      const x = models[k];
      learned.append(el("p", "", PORTS[k].name + "の実績: " + x.n + "日分（" + say(x) + "）" + (x.n ? "。計算式だけで当てた日は、出船" + x.yes + "日のうち" + x.hitYes + "日、欠航" + x.no + "日のうち" + x.hitNo + "日（50%を境に判定）" : "")));
    });
    const wrap = el("div", "scroll"); wrap.append(table);
    box.replaceChildren(wrap, learned);
  }

  $("older").addEventListener("click", () => { back += 4; draw(); loadOld(); });
  $("home").addEventListener("click", () => { back = 0; draw(); });
  $("more").addEventListener("click", () => { long = !long; draw(); });
  $("codeform").hidden = !API;
  $("code").value = code;
  $("codeform").addEventListener("submit", async e => { e.preventDefault(); code = $("code").value.trim(); save(PRE + "code", code); $("codenote").textContent = "確認しています…"; await bookings(); await sync(); $("codenote").textContent = note; compute(); draw(); method(); });

  $("reload").addEventListener("click", () => refresh(true));
  $("close").addEventListener("click", close);
  $("shade").addEventListener("click", close);
  document.addEventListener("keydown", e => { if (e.key === "Escape" && open) close(); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { compute(); draw(); refresh(); } });

  // アプリとして入れる: Android・PCはボタン、iPhoneは手順の案内
  let ask = null;
  addEventListener("beforeinstallprompt", e => { e.preventDefault(); ask = e; $("install").hidden = false; });
  addEventListener("appinstalled", () => { $("app").hidden = true; });
  $("install").addEventListener("click", async () => { if (!ask) return; ask.prompt(); await ask.userChoice; ask = null; $("install").hidden = true; });
  if (window.SHUSSEN_SAMPLE || matchMedia("(display-mode: standalone)").matches || navigator.standalone) $("app").hidden = true;
  if (!window.SHUSSEN_SAMPLE && "serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(() => {});

  compute(); close(); status(); method(); refresh();
})();
