// 各船の公開ページを読み、予約状況と釣果をそろえた形にする。tools/collect.mjs から使う
export function parseCsv(text) {
  const rows = [[""]]; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i], row = rows[rows.length - 1];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { row[row.length - 1] += '"'; i++; } else q = false; } else row[row.length - 1] += c; }
    else if (c === '"') q = true;
    else if (c === ",") row.push("");
    else if (c === "\n") rows.push([""]);
    else if (c !== "\r") row[row.length - 1] += c;
  }
  return rows;
}

const cut = (s, n) => { const c = Array.from(halfOf(s)); return c.length > n ? c.slice(0, n).join("") + "…" : c.join(""); };
const unescape2 = s => String(s || "").replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, "$1").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&");
// ブログの配信（RSS と Atom）。題名に日付があればそれを、なければ投稿日を釣行日とする
export function readFeed(xml, today) {
  return xml.split(/<(?:item|entry)\b/).slice(1).map(x => {
    const get = t => { const m = new RegExp("<" + t + "\\b[^>]*>([\\s\\S]*?)</" + t + ">").exec(x); return m ? unescape2(m[1]) : ""; };
    const title = halfOf(plain(get("title"))), when = new Date(get("pubDate") || get("published")), posted = isNaN(when) ? "" : new Date(when.getTime() + 9 * 3600000).toISOString().slice(0, 10);
    const alt = /<link\b[^>]*rel=['"]alternate['"][^>]*>/.exec(x), url = halfOf(alt ? (/href=['"]([^'"]+)/.exec(alt[0]) || [])[1] : get("link")).replace(/&amp;/g, "&");
    const body = halfOf(plain(get("description") || get("content") || get("summary")).replace(/https?:\/\/\S+|www\.youtube\S*/g, " ").replace(/\n/g, " "));
    const day = posted ? dateOf(title, posted) : "";
    return { date: day && day <= posted ? day : posted, title: cut(title.replace(/^\d{1,2}月\d{1,2}日\s*/, ""), 40), text: cut(body, 45), url: /^https:\/\//.test(url) ? url : "", body: body };
  }).filter(x => x.date);
}

// 風神丸: 「釣行日：2026年12月24日（木）大潮 魚の名前 大きさ 数 コメント」が並ぶ
export function readFujinCatch(html, url) {
  return plain(html).replace(/\n/g, " ").split(/釣行日[：:]/).slice(1).map(s => {
    const t = halfOf(s), m = /^(20\d\d)年(\d{1,2})月(\d{1,2})日\s*(?:[（(].[）)])?\s*(大潮|中潮|小潮|長潮|若潮)?\s*(.*)$/.exec(t);
    return m && { date: m[1] + "-" + ("0" + m[2]).slice(-2) + "-" + ("0" + m[3]).slice(-2), title: "", text: cut(m[5].split(/本日|続きを表示|釣り船詳細/)[0] || m[5], 45), url: url || "https://www.chowari.jp/ship/01686/catch/" };
  }).filter(Boolean);
}

export const halfOf = s => String(s == null ? "" : s).replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 65248)).replace(/[\s\u3000]+/g, " ").trim();
const plain = html => html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, "").replace(/<br\s*\/?>/gi, " ").replace(/<\/(td|th|tr|p|div|li|h\d|caption)>/gi, "\n").replace(/<[^>]*>/g, "")
  .replace(/&nbsp;/g, " ").replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, "&");
// 1日分の書き方を {mark, seats, what} にそろえる
function markOf(text, seats) {
  const s = halfOf(text), m = /(?:空き?|🈳)\s*(\d+)/.exec(s), n = typeof seats === "number" ? seats : m ? Number(m[1]) : null;
  const mark = /休業|定休|休み/.test(s) ? "休" : /貸し?切/.test(s) ? "貸切" : /満|🈵/.test(s) || n === 0 ? "満" : n !== null ? "空" : /空席あり|空き?あり|募集/.test(s) ? "募集" : /❌/.test(s) ? "満" : "";
  const what = s.replace(/(?:空き?|🈳)\s*\d+[.×✕]*|🈳|🈵[×✕]*|❌|満席|満船|満員|空席あり|空き?あり|募集中?|貸し?切り?|(臨時|定)?休業日?|定休日?/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);
  return { mark: mark, seats: mark === "空" ? n : null, what: what };
}

// 「12/26」「12月26日」「2026/12/26」を日付にする。年がなければ今日に近い年
export function dateOf(s, today) {
  const m = /^(?:(20\d\d)[-\/年])?\s*(\d{1,2})[-\/月]\s*(\d{1,2})(?!\d)/.exec(halfOf(s));
  if (!m || +m[2] > 12 || +m[3] > 31) return "";
  const now = Date.parse(today + "T00:00:00Z"), y = Number(today.slice(0, 4)), two = n => ("0" + n).slice(-2);
  return (m[1] ? [Number(m[1])] : [y - 1, y, y + 1]).map(v => v + "-" + two(m[2]) + "-" + two(m[3])).sort((a, b) => Math.abs(Date.parse(a) - now) - Math.abs(Date.parse(b) - now))[0];
}

// こうゆう丸: 見出しに「可否」か「出港」がある列の〇×を読む。見出しが見つからなければ何も返さない
export function readKouyuu(csv, from, to) {
  const rows = parseCsv(csv), go = {}, days = {};
  let head = null;
  rows.forEach(r => {
    const cells = r.map(halfOf), can = cells.findIndex(c => /可否/.test(c) && c.length < 20);
    const col = can >= 0 ? can : cells.findIndex(c => /^(出港|出船)$/.test(c));
    if (col >= 0) { head = { go: col, seat: cells.findIndex(c => /空|残/.test(c) && c.length < 12), what: cells.findIndex(c => /釣り?(もの|物)/.test(c) && c.length < 12) }; return; }
    if (!head) return;
    const k = /^\d{1,2}$/.test(cells[0]) && /^\d{1,2}$/.test(cells[1]) ? dateOf(cells[0] + "/" + cells[1], from) : cells.slice(0, 3).map(c => dateOf(c, from)).filter(Boolean)[0]; // 月と日が別の欄のときもある
    if (!k) return;
    const v = cells[head.go] || "";
    if (/^[〇○◯⭕]/.test(v)) go[k] = "yes"; else if (/^[×✕✖❌xX]/.test(v) && !go[k]) go[k] = "no";
    if (k < from || k > to || head.seat < 0) return;
    const seat = (cells[head.seat] || "").replace(/^空席\s*(?=\d)/, ""), d = markOf([head.what >= 0 ? cells[head.what] : "", /^\d+$/.test(seat) ? "" : seat].join(" "), /^\d+$/.test(seat) ? Number(seat) : undefined);
    if ((d.mark || d.what) && !days[k]) days[k] = d;
  });
  return { go: go, days: days };
}

// 快弘丸: ブログの記事の後半に「12月28日 タチウオ 満席」の行が並ぶ。新しい記事の書き方を優先する
export function readKaikou(xml, from, to) {
  const days = {}; let at = "";
  xml.split(/<item\b/).slice(1).forEach(x => {
    const m = /<description>([\s\S]*?)<\/description>/.exec(x), when = new Date((/<pubDate>([^<]*)</.exec(x) || [])[1]);
    if (!m || isNaN(when)) return;
    const posted = new Date(when.getTime() + 9 * 3600000).toISOString().slice(0, 10), seen = {};
    if (!at) at = when.getTime();
    plain(unescape2(m[1])).split("\n").map(halfOf).forEach(s => {
      const r = /^\d{1,2}月\s*\d{1,2}日\s*(.+)$/.exec(s), k = r && !/釣果/.test(s) ? dateOf(s, posted) : "";
      if (!k || k < from || k > to || days[k] || seen[k]) return;
      const seat = /(\d+)\s*名\s*空/.exec(r[1]), ask = /お客さん/.test(r[1]), mark = seat ? "空" : ask ? "募集" : /満/.test(r[1]) ? "満" : /休/.test(r[1]) ? "休" : /貸し?切/.test(r[1]) ? "貸切" : "";
      const what = cut(r[1].split(/満席|お客さん|貸し?切|休み|\d+\s*名\s*空/)[0], 20) + (ask ? "（お客さんが入れば出船）" : "");
      if (mark || what) { days[k] = { mark: mark, seats: seat ? Number(seat[1]) : null, what: what }; seen[k] = 1; }
    });
  });
  return { days: days, at: at };
}

// 風神丸: 予約サイトの表。見出しの日付の列に ○（受付中）×（満席）休、または残席数が入る
export function readFujin(html, from) {
  const days = {};
  html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, "").split(/<table/i).slice(1).forEach(tb => {
    let at = [];
    tb.split(/<tr/i).slice(1).forEach(tr => {
      const cells = tr.split(/<t[dh]\b/i).slice(1).map(c => halfOf(plain("<i" + c).replace(/\n/g, " ")).replace(/\s/g, "")), dates = cells.map(c => /^(\d{1,2})([日月火水木金土])[（(]/.exec(c)).filter(Boolean);
      if (dates.length >= 5) {
        let t = Date.parse(from + "T00:00:00Z") - 86400000;
        at = dates.map(m => { for (let i = 1; i < 40; i++) { const d = new Date(t + i * 86400000); if (d.getUTCDate() === Number(m[1]) && "日月火水木金土"[d.getUTCDay()] === m[2]) { t = d.getTime(); return d.toISOString().slice(0, 10); } } return ""; });
        return;
      }
      if (!at.length || cells.length < at.length) return;
      const name = cells.slice(0, cells.length - at.length).join(" "), fish = /シロアマダイ|アカムツ|大アジ|タチウオ|オニカサゴ|サワラ|イサキ|カツオ|シロギス/.exec(name);
      cells.slice(-at.length).forEach((c, i) => {
        const k = at[i], n = /^(?:★|NEW!?)?(\d{1,2})$/.exec(c), mark = n ? "空" : /^[○〇◯]/.test(c) ? "受付" : /^[×✕]/.test(c) ? "満" : /^休/.test(c) ? "休" : "";
        if (!k || !mark) return;
        const rank = { 空: 4, 受付: 3, 満: 2, 休: 1 }, old = days[k], what = mark !== "休" && fish ? fish[0] : "";
        if (!old || rank[mark] > rank[old.mark]) days[k] = { mark: mark, seats: n ? Number(n[1]) : null, what: what };
        else if (rank[mark] === rank[old.mark] && what && old.what.indexOf(what) < 0) old.what += "・" + what;
      });
    });
  });
  return days;
}

// 海皇丸: 「25日（金）釣りもの 空き1」の行が並ぶ。月は、日と曜日がそろう最初の日付で決める
export function readKaiou(html, from, to) {
  const days = {};
  let at = Date.parse(from + "T00:00:00Z") - 40 * 86400000;
  plain(html.replace(/<br\s*\/?>/gi, "\n")).replace(/(?=(?:[\d０-９]{1,2}月)?[\d０-９]{1,2}日[\s\u3000]*[（(][\s\u3000]*[日月火水木金土])/g, (m, i, t) => (/[\d０-９月]/.test(t[i - 1] || "") ? "" : "\n")).split("\n").map(halfOf).forEach(s => {
    const m = /^(?:\d{1,2}月)?\s*(\d{1,2})日\s*[（(]\s*([日月火水木金土])[^）)]*[）)]\s*(.*)$/.exec(s);
    if (!m) return;
    for (let i = 0; i < 70; i++) {
      const d = new Date(at + i * 86400000);
      if (d.getUTCDate() !== Number(m[1]) || "日月火水木金土"[d.getUTCDay()] !== m[2]) continue;
      const k = d.toISOString().slice(0, 10);
      at = d.getTime();
      if (m[3] && k >= from && k <= to && !days[k]) days[k] = markOf(m[3]);
      return;
    }
  });
  return days;
}

export function readIcs(text, from, to) {
  const titles = {};
  text.replace(/\r?\n[ \t]/g, "").split("BEGIN:VEVENT").slice(1).forEach(ev => {
    const a = /DTSTART[^:\n]*:(\d{4})(\d{2})(\d{2})/.exec(ev), b = /DTEND;VALUE=DATE:(\d{4})(\d{2})(\d{2})/.exec(ev), t = /\nSUMMARY[^:\n]*:([^\r\n]*)/.exec(ev);
    if (!a || !t || /\nSTATUS:CANCELLED/.test(ev)) return;
    let d = Date.UTC(+a[1], a[2] - 1, +a[3]);
    const end = b ? Date.UTC(+b[1], b[2] - 1, +b[3]) : d + 86400000, name = t[1].replace(/\\([,;\\])/g, "$1").trim();
    for (let i = 0; d < end && i < 120; i++, d += 86400000) {
      const k = new Date(d).toISOString().slice(0, 10);
      if (k >= from && k <= to) (titles[k] = titles[k] || []).push(name);
    }
  });
  const days = {};
  Object.keys(titles).forEach(k => {
    const all = titles[k].map(s => s.replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 65248))), has = re => all.some(s => re.test(s)), seat = all.map(s => /空き?\s*(\d+)/.exec(s)).filter(Boolean)[0];
    const mark = has(/休業|定休/) ? "休" : seat ? "空" : has(/貸切|貸し切り/) ? "貸切" : has(/[❌✕×]|満/) ? "満" : has(/募集/) ? "募集" : "";
    const what = all.filter(s => !/^(❌|✕|×)$|休業|定休|貸切|貸し切り|空き?\s*\d+|満席|募集中/.test(s)).sort().join("、").slice(0, 40);
    if (mark || what) days[k] = { mark: mark, seats: seat ? Number(seat[1]) : null, what: what };
  });
  return days;
}

// ふじ丸: 公開スプレッドシートの「12月」の表のCSV。1列目が日付、2列目が釣りもの、6列目が残席
export function readFuji(csv, from, to, days = {}) {
  let now = "";
  parseCsv(csv).forEach(r => {
    const a = halfOf(r[0]);
    if (a) now = dateOf(a, from);
    if (!now || now < from || now > to || !halfOf(r[1])) return;
    const seat = halfOf(r[5]), d = markOf(r[1], /^\d+$/.test(seat) ? Number(seat) : undefined);
    if (days[now]) { days[now].what = [days[now].what, d.what].filter(Boolean).join("／"); if (d.mark === "空") { days[now].mark = "空"; days[now].seats = Math.max(days[now].seats || 0, d.seats); } } else days[now] = d;
  });
  return days;
}
