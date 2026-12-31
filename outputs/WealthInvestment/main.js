"use strict";
const $ = (id) => document.getElementById(id),
  esc = (x) =>
    String(x ?? "").replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";"),
  sum = (a) => a.reduce((s, x) => s + x, 0),
  uid = () => crypto.randomUUID().replaceAll("-", ""),
  num = (x, d = 2) =>
    Number(x).toLocaleString("zh-CN", {
      minimumFractionDigits: d,
      maximumFractionDigits: d,
    }),
  round = (n, d = 2) =>
    +Number(Math.round((n + Number.EPSILON) * 10 ** d) / 10 ** d).toFixed(d),
  clone = structuredClone,
  local = () => new Date().toLocaleDateString("sv-SE"),
  stamp = () => new Date().toLocaleString("sv-SE"),
  iso = (d) => !d ? "暂无" : d.slice(0, 4) + "-" + d.slice(4, 6) + "-" + d.slice(6),
  days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000),
  plus = (d, n) =>
    new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10),
  check = (ok, t) => {
    if (!ok) throw Error(t);
  },
  money = (x, c = db.unit) =>
    "<span class=money>" + (c === "CNY" ? "¥" : "HK$") + num(x) + "</span>",
  base = (x, c) => x * (c === "HKD" ? db.fx : 1),
  M = (x) => money(x / (db.unit === "HKD" ? db.fx : 1)),
  signed = (x) =>
    '<span class="money ' +
    (x < 0 ? "neg" : "pos") +
    '">' +
    (x > 0 ? "+" : "") +
    M(x) +
    "</span>",
  val = (a) => base(a.amount, a.cur),
  pct = (x, t) => (t ? ((x / t) * 100).toFixed(1) + "%" : "0%"),
  A = (id) => db.accounts.find((a) => a.id === id),
  cash = (a) => ["储蓄", "现金"].includes(a.type),
  active = () => db.accounts.filter((a) => a.active),
  funds = () => active().filter((a) => a.type === "基金"),
  banks = () => active().filter(cash),
  terms = () => active().filter((a) => a.type === "定期"),
  pending = () => active().filter((a) => a.type === "在途"),
  valid = () => db.events.filter((e) => !e.void),
  sym = (a) => esc(a.name) + " · " + a.cur,
  dtoday = () => local();
let db,
  rev,
  page = 0,
  span = 30,
  group = 0,
  trend = 1,
  scope = "全部",
  sort = "金额",
  search = "",
  from = "",
  to = "",
  kind = "",
  who = "",
  busy = false,
  timer,
  apiKey = "",
  auto,
  hidden = false;
const pages = [
    "资产总览",
    "我的账户",
    "资金流水",
    "储蓄管理",
    "基金管理",
    "证券持仓",
    "汇率与数据",
  ],
  icons = [
    "M3 3h7v7H3z M14 3h7v10h-7z M3 14h7v7H3z M14 17h7v4h-7z",
    "M3 6h18v14H3z M3 6l15-3v3 M21 11h-6v4h6",
    "M3 7h18l-4-4 M21 17H3l4 4",
    "M2 8l10-5 10 5H2 M5 11v7 M12 11v7 M19 11v7 M2 21h20",
    "M3 20V4 M3 20h18 M6 15l5-6 4 3 6-8",
    "M3 17l5-5 4 4 9-11 M15 5h6v6",
    "M3 6h18 M3 18h18 M8 3v6 M16 15v6 M3 12h18",
  ],
  colors = [
    "#18876e",
    "#8acdb3",
    "#7391c2",
    "#e7b264",
    "#aa93d4",
    "#7cbcc9",
    "#dd9079",
  ];
const btn = (t, fn, c = "link") =>
    `<button type="button" class="${c}" onclick="${fn}">${t}</button>`,
  empty = (t) => "<div class=empty>" + t + "</div>",
  table = (h, rows) =>
    rows.length
      ? "<div class=scroll><table><thead><tr>" +
        h
          .split("|")
          .map((x) => "<th>" + x + "</th>")
          .join("") +
        "</tr></thead><tbody>" +
        rows
          .map(
            (r) =>
              "<tr>" + r.map((x) => "<td>" + x + "</td>").join("") + "</tr>",
          )
          .join("") +
        "</tbody></table></div>"
      : empty("暂无记录"),
  seg = (labels, i, key) =>
    "<div class=seg>" +
    labels
      .map((l, j) =>
        btn(l, key + "=" + j + ";render()", i === j ? "selected" : ""),
      )
      .join("") +
    "</div>",
  options = (list, v) =>
    list
      .map((x) => {
        let [id, label] = Array.isArray(x) ? x : [x, x];
        return `<option value="${esc(id)}" ${id == v ? "selected" : ""}>${esc(label)}</option>`;
      })
      .join(""),
  action = (op, a, t = op) => btn(t, `deal('${op}','${a?.id || ""}')`),
  view = (a) => btn("流水", `go(2,'${a.id}')`),
  badge = (t) => "<span class=pill>" + esc(t) + "</span>";
function toast(t) {
  $("toast").textContent = t;
  $("toast").hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => ($("toast").hidden = true), 3800);
}
async function api(path, p) {
  let r = await fetch(
      "/" + path,
      p
        ? {
            method: "POST",
            headers: { "X-WI": "2", "Content-Type": "application/json" },
            body: JSON.stringify({ ...p, rev }),
          }
        : {},
    ),
    s = await r.json();
  check(r.ok, s.error || "服务异常");
  return s;
}
function accept(s) {
  daily = s.daily || [];
  runs = s.runs || [];
  lastOK = s.lastOK;
  db = s.db;
  rev = s.rev;
  render();
}
async function save(reason, fn, path = "save", extra = {}) {
  if (busy) return;
  busy = true;
  let old = db;
  db = clone(old);
  try {
    fn();
    let r = await api(path, path === "save" ? { reason, db } : extra);
    $("dlg").close();
    accept(r);
    toast(reason + " · 已保存");
  } catch (e) {
    db = old;
    if ($("dlg").open && $("err")) $("err").textContent = e.message;
    else alert(e.message);
    render();
  } finally {
    busy = false;
  }
}
function changeUnit(u) {
  save("切换币种", () => (db.unit = u));
}
function hideMoney() {
  hidden = document.body.classList.toggle("mask");
  $("privacy").textContent = hidden ? "显示金额" : "隐藏金额";
  render();
}
function go(i, id = "") {
  page = i;
  scope = "全部";
  who = id;
  kind = search = from = to = "";
  render();
  scrollTo(0, 0);
}
function render() {
  if (!db) return;
  $("unit").value = db.unit;
  $("title").textContent = pages[page];
  $("subtitle").textContent =
    local() + "　 /　1 HKD = " + db.fx.toFixed(5) + " CNY　·　" + db.src;
  $("nav").innerHTML = pages
    .map((x, i) =>
      btn(
        '<svg viewBox="0 0 24 24"><path d="' + icons[i] + '"/></svg>' + x,
        "go(" + i + ")",
        i === page ? "on" : "",
      ),
    )
    .join("");
  $("app").innerHTML = [
    home,
    accounts,
    ledger,
    saving,
    fundPage,
    stocks,
    settings,
  ][page]();
  if (!page) {
    $("app").insertAdjacentHTML("beforeend", breakdown());
    plot();
  }
  if (page === 0 || page === 5)
    $("app").insertAdjacentHTML("afterbegin", syncBar());
  if (page === 6) {
    $("app").insertAdjacentHTML(
      "afterbegin",
      '<section id="mobilePanel">正在检查手机连接…</section>' + syncPanel(),
    );
    mobilePanel();
  }
  if (page === 2) rows();
}
function totalStock() {
  return sum(db.stocks.map((a) => a.total));
}
function flow(es) {
  let inc = 0,
    out = 0;
  for (let e of es) {
    inc += e.income || 0;
    out += e.expense || 0;
  }
  return [inc, out];
}
function track(x, t) {
  return `<div class=track><i style="width:${pct(x, t)}"></i></div>`;
}
function stats(title, v, desc, b, c, d, e, f, g) {
  return `<div class="grid stats"><section class=hero><svg viewBox="0 0 400 140" preserveAspectRatio="none">${Array.from({ length: 28 }, (_, i) => '<path fill="none" stroke="#93ebb7" stroke-width=".7" d="M90 ' + (170 + i * 4) + "Q225 " + (72 + i * 4) + " 290 " + (106 + i * 2) + "T435 " + (-35 + i * 6) + '"/>').join("")}</svg><div>${title}<div class=num>${v}</div><small>${desc}</small></div></section><section>${b}<div class=num>${c}</div><small>${d}</small></section><section>${e}<div class=num>${f}</div><small>${g}</small></section></div>`;
}
function balancesAt(d) {
  let a = new Map(db.accounts.map((x) => [x.id, x]));
  for (let e of valid().slice().reverse())
    if (e.date > d)
      for (let c of e.changes)
        c.before ? a.set(c.id, c.before) : a.delete(c.id);
  return [...a.values()].filter((x) => x && x.active && x.born <= d);
}
function series() {
  let end = trend
      ? iso(
          db.stocks
            .map((a) => a.trend.at(-1)[0])
            .sort()
            .at(-1),
        )
      : local(),
    first = trend
      ? db.stocks.flatMap((a) => a.trend.map((t) => iso(t[0]))).sort()[0]
      : db.start,
    start = span && plus(end, 1 - span) > first ? plus(end, 1 - span) : first,
    n = Math.max(0, days(start, end)),
    data = [];
  for (let i = 0; i <= n; i++) {
    let d = plus(start, i),
      fx = db.rates.findLast((r) => r[0] <= d)?.[1] || db.fx,
      stock = sum(
        db.stocks.map((a) =>
          d >= iso(a.trend.at(-1)[0])
            ? a.total
            : a.trend.findLast((t) => iso(t[0]) <= d)?.[1] || 0,
        ),
      ),
      items = trend ? [] : balancesAt(d),
      v = ["现金", "储蓄", "定期", "基金", "在途"].map((k) =>
        sum(
          items
            .filter((a) => a.type === k)
            .map((a) => a.amount * (a.cur === "HKD" ? fx : 1)),
        ),
      );
    let snap = !trend && daily.find((r) => r.day === d);
    if (snap) {
      data.push([
        d,
        snap.parts.map((x) => x / (db.unit === "HKD" ? snap.fx : 1)),
      ]);
      continue;
    }
    data.push([d, [stock, ...v].map((x) => x / (db.unit === "HKD" ? fx : 1))]);
  }
  return data;
}
function home() {
  if (!db.stocks.length) trend = 0;
  let a = active(),
    s = totalStock(),
    cashS = sum(db.stocks.map((x) => x.cash)),
    t = s + sum(a.map(val)),
    [i, o] = flow(
      valid().filter((e) => e.date.startsWith(local().slice(0, 7))),
    ),
    due = terms().filter((x) => days(local(), x.end) <= 7).length,
    plans = db.plans.filter((p) => p.next <= local()).length,
    rank = [
      ...db.stocks.map((x) => [x.name, x.total]),
      ...a.map((x) => [x.name, val(x)]),
    ].sort((a, b) => b[1] - a[1]),
    dist = group
      ? [
          [
            "人民币（含证券折算）",
            s + sum(a.filter((x) => x.cur === "CNY").map(val)),
          ],
          ["港币", sum(a.filter((x) => x.cur === "HKD").map(val))],
        ]
      : [
          ["证券持仓", s - cashS],
          ["证券可用", cashS],
          ...["现金", "储蓄", "定期", "基金", "在途"].map((k) => [
            k,
            sum(a.filter((x) => x.type === k).map(val)),
          ]),
        ],
    z = 0;
  return (
    (!db.migrated && !db.accounts.length
      ? "<div class=notice>在「我的账户」新增账户即可开始记账。已有旧版备份也可直接导入。 " +
        btn("新增账户", "edit()", "primary") + " " +
        btn("迁移旧账本", "importFile('备份')") +
        "</div>"
      : "") +
    (due || plans || pending().length
      ? "<div class=notice>待处理　" +
        btn("7 天内到期或逾期 " + due + " 笔", "go(3)") +
        btn(
          "到期定投 " + plans + " 笔 · 在途 " + pending().length + " 笔",
          "go(4)",
        ) +
        "</div>"
      : "") +
    stats(
      "总资产 · " + db.unit,
      M(t),
      a.length +
        db.stocks.length +
        " 个账户　·　证券快照 " +
        iso(
          db.stocks
            .map((x) => x.trend.at(-1)[0])
            .sort()
            .at(-1),
        ),
      "现金与活期",
      M(sum(banks().map(val))),
      "定期 " + M(sum(terms().map(val))) + "　基金 " + M(sum(funds().map(val))),
      "本月收支结余",
      signed(i - o),
      "收入 " + M(i) + "　支出 " + M(o),
    ) +
    `<div class="grid graphs"><section><div class=row>${seg(["总资产", "证券资产"], trend, "trend")}<div class=seg>${[7, 30, 90, 0].map((n) => btn(n ? n + "天" : "全部", "span=" + n + ";render()", span === n ? "selected" : "")).join("")}</div></div><p id=plotTitle></p><div class=plot id=plot></div><small>${trend ? "含出入金，非投资收益" : "全量记录始于 " + db.start + "，优先采用每日快照，缺失日按流水估算"} · 缺失报价沿用前值</small></section><section><div class=row><h2>资产分布</h2>${seg(["类别", "币种"], group, "group")}</div><div class=ring style="background:conic-gradient(${t ? dist.map((r, j) => colors[j] + " " + z + "% " + (z += (100 * r[1]) / t) + "%").join(",") : "#eee"})"><div><small>资产占比</small><b style="font-size:21px">${dist.filter((r) => r[1] > 0).length} ${group ? "币种" : "类别"}</b></div></div><div class=legend>${dist.map(([n, v], j) => '<span><i class=dot style="background:' + colors[j] + '"></i>' + n + "</span><b>" + M(v) + "</b><small>" + pct(v, t) + "</small>").join("")}</div></section></div><div class=grid>${pnlPanel()}${monthly()}</div><div class=grid><section><div class=row><h2>账户排名</h2>${btn("全部账户 →", "go(1)")}</div>${rank
      .slice(0, 6)
      .map(
        ([n, v]) =>
          "<div class=row><span>" +
          esc(n) +
          "</span><b>" +
          M(v) +
          "</b></div>" +
          track(v, t),
      )
      .join(
        "",
      )}</section><section><div class=row><h2>最近动态</h2>${btn("全部流水 →", "go(2)")}</div>${
      valid().length
        ? valid()
            .slice(-6)
            .reverse()
            .map(
              (e) =>
                "<hr><div class=row><b>" +
                esc(e.type) +
                "</b>" +
                money(e.amount, e.cur) +
                "</div><small>" +
                esc(e.date + "　" + e.label) +
                "</small>",
            )
            .join("")
        : empty("期初余额已计入，等待第一笔交易")
    }<div class=bar>${action("支出")}${action("申购")}${action("换汇")}${btn("新增账户", "edit()")}</div></section></div>`
  );
}
function plot() {
  let el = $("plot");
  if (!el) return;
  let data = series(),
    v = data.map((r) => sum(r[1])),
    lo = Math.min(...v),
    hi = Math.max(...v),
    w = el.clientWidth,
    h = el.clientHeight,
    n = v.length - 1,
    x = (i) => (n ? 64 + (i * (w - 88)) / n : w / 2),
    y = (a) =>
      h - 35 - ((a - lo) / (hi - lo || 1)) * (h - 65) - (hi === lo ? 70 : 0);
  $("plotTitle").innerHTML =
    '<b style="font-size:20px">' +
    money(v[n]) +
    "</b>　<small>" +
    (n
      ? "区间变化 " + money(v[n] - v[0])
      : "今日起记录 · 切换至证券资产可看历史走势") +
    "</small>";
  el.innerHTML =
    '<canvas style="width:100%;height:100%" width=' +
    w * 2 +
    " height=" +
    h * 2 +
    "></canvas><div id=tip class=tip hidden></div>";
  let c = el.firstChild.getContext("2d");
  c.scale(2, 2);
  c.font = "12px Segoe UI";
  c.fillStyle = "#688381";
  for (let i = 0; i < 5; i++) {
    let a = lo + ((hi - lo) * i) / 4,
      b = y(a);
    if (!n && i) break;
    c.strokeStyle = "#e3ece9";
    c.beginPath();
    c.moveTo(62, b);
    c.lineTo(w, b);
    c.stroke();
    if (!hidden) c.fillText(num(a / 10000) + "万", 0, b + 4);
    if (lo === hi) break;
  }
  c.beginPath();
  data.forEach(([d], i) => {
    c.lineTo(x(i), y(v[i]));
    if (
      i === n ||
      (i % Math.ceil(data.length / (w < 450 ? 3 : 6)) === 0 && x(n) - x(i) > 48)
    )
      c.fillText(d.slice(5), x(i) - 16, h - 6);
  });
  c.strokeStyle = "#118466";
  c.lineWidth = 2.6;
  c.stroke();
  c.lineTo(x(n), h - 30);
  c.lineTo(x(0), h - 30);
  let g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, "#36bf9e60");
  g.addColorStop(1, "#36bf9e00");
  c.fillStyle = g;
  c.fill();
  c.beginPath();
  c.arc(x(n), y(v[n]), 5, 0, 7);
  c.fillStyle = "#148268";
  c.fill();
  el.onpointermove = (e) => {
    let i = Math.max(
        0,
        Math.min(
          n,
          Math.round(
            ((e.clientX - el.getBoundingClientRect().left - 64) * n) / (w - 88),
          ),
        ),
      ),
      t = $("tip");
    t.hidden = false;
    t.style.left = Math.max(0, Math.min(w - 170, x(i) - 68)) + "px";
    t.innerHTML = data[i][0] + "<br>" + money(v[i]);
  };
  el.onpointerleave = () => ($("tip").hidden = true);
}
window.onresize = plot;
function accounts() {
  let list = db.accounts
      .filter(
        (a) =>
          !a.deleted &&
          (scope === "全部" ||
            (scope === "归档" ? !a.active : a.active && a.type === scope)),
      )
      .sort((a, b) =>
        sort === "金额"
          ? val(b) - val(a)
          : String(a[sort] || "").localeCompare(String(b[sort] || ""), "zh-CN"),
      ),
    groups = Object.groupBy(list, (a) =>
      sort === "金额" ? "账户明细" : a[sort] || "未分类",
    );
  return (
    `<div class="row space"><div class=bar><select aria-label="分类" onchange="scope=this.value;render()">${options(["全部", "现金", "储蓄", "基金", "定期", "在途", "归档"], scope)}</select><select aria-label="分组" onchange="sort=this.value;render()">${options(
      [
        ["金额", "按金额排序"],
        ["bank", "按银行分组"],
        ["cur", "按币种分组"],
        ["type", "按类型分组"],
        ["tag", "按用途分组"],
      ],
      sort,
    )}</select></div>${btn("＋ 新增账户", "edit()", "primary")}</div>` +
    Object.entries(groups)
      .map(
        ([k, l]) =>
          "<h2>" +
          esc(k) +
          "</h2><div class=cards>" +
          l.map(card).join("") +
          "</div>",
      )
      .join("") +
    (!list.length
      ? "<section class=space>" +
        empty("暂无此类账户，点击新增账户开始记录") +
        "</section>"
      : "") +
    "<section><div class=row><h2>同花顺 · 只读</h2>" +
    btn("查看持仓 →", "go(5)") +
    "</div>" +
    table(
      "账户|账本资产|可用资金|同步时间",
      db.stocks.map((a) => [esc(a.name), M(a.total), M(a.cash), esc(a.sync)]),
    ) +
    "</section>"
  );
}
function card(a) {
  let es = valid().filter((e) => e.changes.some((c) => c.id === a.id)),
    ds = es
      .filter(
        (e) =>
          e.date.startsWith(local().slice(0, 7)) &&
          [
            "收入",
            "支出",
            "转账",
            "换汇",
            "申购",
            "赎回",
            "到账",
            "存入定期",
            "提前支取",
            "到期支取",
            "现金分红",
            "定投",
          ].includes(e.type),
      )
      .map((e) => e.changes.find((c) => c.id === a.id))
      .map((c) => c.after.amount - (c.before?.amount || 0)),
    vs = Array.from(
      { length: 30 },
      (_, j) =>
        balancesAt(plus(local(), j - 29)).find((b) => b.id === a.id)?.amount,
    ).filter((x) => x != null),
    min = Math.min(...vs),
    range = Math.max(...vs) - min || 1;
  return `<section class=card><div class=row><h3><span class=badge style="border-left:4px solid ${colors[+a.color || 0] || colors[0]}">${esc(a.type)}</span>${esc(a.name)}</h3>${badge(a.active ? a.cur : "已归档")}</div><div class=num>${money(a.amount, a.cur)}</div><small>${esc([a.bank, a.tail, a.tag, a.memo].filter(Boolean).join(" · ")) || "折合 " + M(val(a))}</small>${cash(a) ? '<svg viewBox="0 0 300 46" preserveAspectRatio="none"><polyline fill="none" stroke="#319379" stroke-width="2" points="' + vs.map((v, i) => [(300 * i) / Math.max(1, vs.length - 1), 39 - ((v - min) / range) * 33].join(",")).join(" ") + '"/></svg><div class=row><small>本月流入 ' + money(sum(ds.filter((x) => x > 0)), a.cur) + "</small><small>流出 " + money(-sum(ds.filter((x) => x < 0)), a.cur) + "</small></div>" : ""}<div class=bar>${a.active ? (cash(a) ? ["收入", "支出", "转账", "校准"].map((t) => action(t, a)).join("") : a.type === "基金" ? action("申购", a) + action("赎回", a) + action("更新净值", a) : a.type === "定期" ? btn("管理存款", "go(3)") : action("到账", a)) : ""}${view(a)}${cash(a) || a.type === "基金" ? btn("管理", `edit('${a.id}')`) : ""}</div></section>`;
}
function ledger() {
  return `<section><div class=row><h2>本地流水</h2>${btn("导出 CSV", "csv()", "mini")}</div><div class=bar><input type=search placeholder="账户、分类、备注" oninput="search=this.value;rows()" value="${esc(search)}"><select aria-label=账户 onchange="who=this.value;rows()">${options([["", "全部账户"], ...db.accounts.map((a) => [a.id, a.name])], who)}</select><select aria-label=类型 onchange="kind=this.value;rows()">${options([["", "全部类型"], ...new Set(db.events.map((e) => e.type))], kind)}</select><input type=date aria-label=开始 value="${from}" onchange="from=this.value;rows()">至<input type=date aria-label=截止 value="${to}" onchange="to=this.value;rows()">${btn("清空", "go(2)")}</div><div id=rows></div><p class=hint>内部转账、投资本金和校准不计入收支。手续费按交易日记录汇率计入支出。撤销须从该账户最近一笔操作开始。</p></section><section><details><summary>旧版变更记录 · ${db.legacy.length} 条</summary>${table(
    "时间|操作|账户|原余额|新余额",
    db.legacy.map((r) =>
      r.map((x) => "<span class=money>" + esc(x) + "</span>"),
    ),
  )}</details></section><section><details><summary>同花顺交易流水 · 只读</summary>${tradeTable()}</details></section>`;
}
function filtered() {
  return db.events
    .filter(
      (e) =>
        (!kind || e.type === kind) &&
        (!who || e.changes.some((c) => c.id === who)) &&
        (!from || e.date >= from) &&
        (!to || e.date <= to) &&
        [e.label, e.memo, e.cat, e.type]
          .join(" ")
          .toLowerCase()
          .includes(search.toLowerCase()),
    )
    .reverse()
    .sort((a, b) => b.date.localeCompare(a.date));
}
function rows() {
  let es = filtered(),
    [i, o] = flow(es.filter((e) => !e.void));
  $("rows").innerHTML =
    flowsChart(es) +
    "<p>" +
    es.length +
    " 条　收入 " +
    M(i) +
    "　支出 " +
    M(o) +
    "　结余 " +
    signed(i - o) +
    "</p>" +
    table(
      "日期|业务|账户 / 备注|原币金额|手续费|操作",
      es.map((e) => [
        esc(e.date),
        badge(e.type) + " " + esc(e.cat),
        "<details><summary>" +
          esc(e.label) +
          "</summary>" +
          e.changes
            .map(
              (c) =>
                esc(c.after.name) +
                " " +
                money(c.before?.amount || 0, c.after.cur) +
                " → " +
                money(c.after.amount, c.after.cur),
            )
            .join("<br>") +
          "<br>" +
          esc(e.detail) +
          "</details><small>" +
          esc(e.memo) +
          "</small>",
        money(e.amount, e.cur),
        money(e.fee || 0, e.cur),
        e.void ? "已撤销" : btn("撤销", `undo('${e.id}')`),
      ]),
    );
}
function csv() {
  download(
    "流水.csv",
    "﻿" +
      [
        [
          "日期",
          "操作",
          "分类",
          "账户",
          "金额",
          "币种",
          "手续费",
          "备注",
          "状态",
        ],
        ...filtered().map((e) => [
          e.date,
          e.type,
          e.cat,
          e.label,
          e.amount,
          e.cur,
          e.fee,
          e.memo,
          e.void ? "已撤销" : "有效",
        ]),
      ]
        .map((r) =>
          r
            .map(
              (x) =>
                '"' +
                String(x ?? "")
                  .replace(/^[=+@-]/, "'$&")
                  .replaceAll('"', '""') +
                '"',
            )
            .join(","),
        )
        .join("\r\n"),
    "text/csv",
  );
}
function saving() {
  let t = terms().sort((a, b) => a.end.localeCompare(b.end)),
    v = sum(t.map(val)),
    b = sum(banks().map(val)),
    interest = sum(t.map((a) => base(earn(a), a.cur)));
  return (
    stats(
      "现金及储蓄",
      M(v + b),
      "包括现金、活期与定期",
      "可随时取用",
      M(b),
      banks().length + " 个现金及储蓄账户",
      "定期本金",
      M(v),
      "预计到期利息 " + M(interest),
    ) +
    `<section><div class=row><h2>到期时间轴</h2>${action("存入定期", null, "＋ 存入定期")}</div>${t.map((a) => `<hr><div class=row><h3>${esc(a.end)}　${esc(a.name)}　${badge(days(local(), a.end) <= 0 ? "已到期" : "剩余 " + days(local(), a.end) + " 天")}</h3><b>${money(a.amount, a.cur)}</b></div>${track(Math.min(days(a.begin, local()), days(a.begin, a.end)), days(a.begin, a.end))}<div class=row><small>${esc(a.begin)} 起　年利率 ${esc(a.rate)}%　预计利息 ${money(earn(a), a.cur)}　${a.renew ? "计划续存" : "到期转活期"} · ${esc(A(a.link)?.name)}</small><div class=bar>${action(local() >= a.end ? "到期支取" : "提前支取", a)}${local() >= a.end ? action("续存", a) : ""}${view(a)}</div></div>`).join("") || empty("暂无定期存款")}<div class=hint>预计利息按实际天数 / 365 单利估算。到期仅提醒，支取或续存时请确认实际利息。</div></section><div class=cards>${banks().map(card).join("")}</div>`
  );
}
const earn = (a) =>
  round((((a.amount * a.rate) / 100) * days(a.begin, a.end)) / 365);
function fundPage() {
  let f = funds(),
    v = sum(f.map(val)),
    g = sum(
      f
        .filter((a) => a.cost != null)
        .map((a) => base(a.amount - a.cost, a.cur)),
    );
  return (
    stats(
      "基金总市值",
      M(v),
      f.length + " 只持有或跟踪的基金",
      "持仓浮盈亏",
      signed(g),
      "仅统计已填成本的持仓",
      "赎回在途",
      M(sum(pending().map(val))),
      pending().length + " 笔待到账",
    ) +
    fundCompare(f) +
    `<section><div class=row><h2>基金持仓</h2><div class=bar>${btn("＋ 新建基金", "edit('','基金')", "primary")}${action("申购")}${action("赎回")}</div></div>${table(
      "基金 / 代码|关联账户|份额|净值|原币市值|剩余成本|操作",
      f.map((a) => [
        esc(a.name) + "<small>" + esc(a.code) + "</small>",
        esc(A(a.link)?.name || "未关联"),
        "<span class=money>" + esc(a.qty) + "</span>",
        esc(a.nav),
        money(a.amount, a.cur),
        a.cost == null
          ? "—"
          : money(a.cost, a.cur) +
            "<small>浮盈亏 " +
            money(a.amount - a.cost, a.cur) +
            "</small>",
        action("更新净值", a) +
          action("现金分红", a, "分红") +
          action("红利再投", a, "再投") +
          btn("管理", `edit('${a.id}')`),
      ]),
    )}</section><section><h2>赎回待到账</h2>${table(
      "基金|收款账户|金额|状态",
      pending().map((a) => [
        esc(a.name),
        esc(A(a.link)?.name),
        money(a.amount, a.cur),
        action("到账", a, "确认到账"),
      ]),
    )}</section><section><div class=row><h2>定投计划</h2>${btn("＋ 新建计划", "plan()")}</div><small>按计划提醒，手动确认后扣款并增加份额。</small>${table(
      "基金|扣款账户|每期金额|周期|下次日期|操作",
      db.plans.map((p) => [
        esc(A(p.fund)?.name),
        esc(A(p.bank)?.name),
        money(p.amount, A(p.fund)?.cur),
        esc(p.period),
        esc(p.next),
        btn("执行", `deal('定投','${p.fund}','${p.id}')`) +
          btn("编辑", `plan('${p.id}')`),
      ]),
    )}</section>`
  );
}
function tradeTable() {
  return table(
    "日期|账户|操作|证券|数量|金额|费用",
    db.stocks
      .flatMap((a) =>
        a.trades.map(([d, o, n, b, x, f]) => [
          esc(d),
          esc(a.name),
          esc(o),
          esc(n),
          "<span class=money>" + esc(b) + "</span>",
          money(x, "CNY"),
          money(f, "CNY"),
        ]),
      )
      .sort((a, b) => b[0].localeCompare(a[0])),
  );
}
function filterStocks(el) {
  for (let r of el.closest("section").querySelectorAll("tbody tr"))
    r.hidden = !r.textContent
      .toLowerCase()
      .includes(el.value.trim().toLowerCase());
}
function stocks() {
  if (!db.stocks.length) return empty("暂无证券数据，请在汇率与数据中导入快照或配置同花顺同步");
  let d = db.stocks
    .map((a) => a.trend.at(-1)[0])
    .sort()
    .at(-1);
  return (
    stats(
      "证券总资产",
      M(totalStock()),
      "同花顺快照 · " + iso(d),
      "当日盈亏",
      signed(
        sum(db.stocks.map((a) => a.trend.find((r) => r[0] === d)?.[2] || 0)),
      ),
      "按账本当日记录",
      "持仓浮盈亏",
      signed(sum(db.stocks.flatMap((a) => a.hold.map((h) => +h[5])))),
      "不含手动基金",
    ) +
    positionCharts() +
    db.stocks
      .map(
        (a) =>
          "<section><div class=row><h2>" +
          esc(a.name) +
          "　" +
          M(a.total) +
          "</h2><small>可用 " +
          M(a.cash) +
          "　" +
          esc(a.sync) +
          "</small></div>" +
          table(
            "证券|代码|数量|原币现价|市值|浮盈亏|占比",
            a.hold.map(([c, n, b, p, x, y]) => [
              esc(n),
              esc(c),
              "<span class=money>" + esc(b) + "</span>",
              (String(c).length === 5 ? "HK$" : "¥") + esc(p),
              M(x),
              signed(y),
              pct(x, a.total),
            ]),
          ) +
          "</section>",
      )
      .join("") +
    "<section><h2>同花顺流水</h2><input type=search placeholder=搜索证券、账户或操作 oninput=filterStocks(this)>　<small>金额按账本人民币口径展示，港股市值不重复折算。</small>" +
    tradeTable() +
    "</section>"
  );
}
const field = (label, name, v = "", type = "text", attrs = "required") =>
    `<label>${label}<input type="${type}" name="${name}" value="${esc(v)}" ${attrs} ${type === "text" ? "maxlength=150" : ""}></label>`,
  N = (l, n, v = "", min = 0, step = "0.01", required = true) =>
    field(
      l,
      n,
      v,
      "number",
      `min="${min}" step="${step}" max="1000000000000" ${required ? "required" : ""}`,
    ),
  S = (l, n, list, v) =>
    `<label>${l}<select name="${n}" required>${options(list, v)}</select></label>`,
  choices = (list) =>
    list.map((a) => [
      a.id,
      a.name + " · " + a.cur + " " + (hidden ? "***" : num(a.amount)),
    ]),
  F = () => $("entry").elements,
  data = () => Object.fromEntries(new FormData($("entry"))),
  note = () => field("备注（选填）", "memo", "", "text", ""),
  dateInput = (v = local()) =>
    field(
      "交易日期",
      "date",
      v,
      "date",
      `min="${db.start}" max="${local()}" required`,
    );
function drawer(title, body, submit, button = "确认保存") {
  let d = $("dlg");
  d.innerHTML = `<div class=row><h2>${title}</h2>${btn("关闭 ×", "$('dlg').close()")}</div><form id=entry>${body}<p class=danger id=err role=alert></p><div class=actions>${btn("取消", "$('dlg').close()", "")}<button class=primary>${button}</button></div></form>`;
  $("entry").onsubmit = (e) => {
    e.preventDefault();
    $("err").textContent = "";
    try {
      submit(data());
    } catch (err) {
      $("err").textContent = err.message;
    }
  };
  if (!d.open) d.showModal();
}
function record(type, r, fn) {
  save(type, () => {
    let before = clone(db.accounts),
      e = {
        id: uid(),
        date: r.date || local(),
        time: stamp(),
        type,
        cat: r.cat || "",
        memo: r.memo || "",
        cur: "CNY",
        amount: 0,
        fee: 0,
        fx: db.fx,
        changes: [],
      };
    check(e.date >= db.start && e.date <= local(), "日期应在启用日和今天之间");
    fn(e);
    for (let a of db.accounts) {
      let b = before.find((x) => x.id === a.id);
      if (JSON.stringify(a) === JSON.stringify(b) && !e.touch?.includes(a.id))
        continue;
      check(!b || b.born <= e.date, "交易日期不能早于开户日期");
      check(
        !valid().some(
          (x) => x.date > e.date && x.changes.some((c) => c.id === a.id),
        ),
        "该账户已有更晚的操作，请先撤销相关操作或使用较晚日期",
      );
      check(
        a.amount >= 0 && Number.isFinite(a.amount),
        "余额不足，请检查金额和手续费",
      );
      a.time = e.time;
      e.changes.push({ id: a.id, before: b || null, after: clone(a) });
    }
    check(e.changes.length, "没有变化，请核对输入");
    db.events.push(e);
  });
}
function undo(id) {
  if (!confirm("撤销此笔操作并恢复涉及的全部账户？")) return;
  save("撤销", () => {
    let e = db.events.find((x) => x.id === id);
    check(e && !e.void, "已撤销");
    for (let c of e.changes) {
      check(
        valid().findLast((x) => x.changes.some((y) => y.id === c.id))?.id ===
          id,
        "请先撤销关联账户后续的操作",
      );
      if (!c.before) {
        check(
          !db.plans.some((p) => [p.fund, p.bank].includes(c.id)) &&
            !db.accounts.some((a) => a.active && a.link === c.id),
          "账户仍有关联，请先解除",
        );
        db.accounts = db.accounts.filter((a) => a.id !== c.id);
      } else
        db.accounts[db.accounts.findIndex((a) => a.id === c.id)] = clone(
          c.before,
        );
    }
    if (e.plan) {
      let p = db.plans.find((x) => x.id === e.plan.id);
      if (p && p.next === e.next) p.next = e.plan.next;
    }
    e.void = stamp();
  });
}
function edit(id = "", initial = "储蓄") {
  let a = A(id) || { type: initial, cur: "CNY", active: true };
  let body =
    field("账户名称", "name", a.name) +
    (id
      ? badge(a.type + " · " + a.cur)
      : S("账户类型", "type", ["储蓄", "现金", "基金"], a.type) +
        S("币种", "cur", ["CNY", "HKD"], a.cur)) +
    "<div id=specific></div>" +
    field("银行或平台", "bank", a.bank, "text", "") +
    field("尾号（选填）", "tail", a.tail, "text", "maxlength=4") +
    field("用途标签", "tag", a.tag, "text", "") +
    S(
      "标识颜色",
      "color",
      ["松绿", "薄荷", "蓝色", "琥珀", "紫色", "湖蓝", "珊瑚"].map((s, i) => [
        i,
        s,
      ]),
      a.color,
    ) +
    field("备注", "memo", a.memo, "text", "") +
    (id
      ? S("账户状态", "state", ["正常", "归档"], a.active ? "正常" : "归档") +
        btn("移除账户", `removeAcc('${id}')`, "danger")
      : "");
  drawer(id ? "管理账户" : "新增账户", body, (r) => {
    r.name = r.name.trim();
    check(r.name, "请输入名称");
    record(id ? "账户管理" : "期初余额", r, (e) => {
      let x = id
        ? A(id)
        : {
            id: uid(),
            born: local(),
            type: r.type,
            cur: r.cur,
            amount: +r.amount || 0,
          };
      if (!id) db.accounts.push(x);
      if (r.state === "归档") canArchive(x);
      Object.assign(x, {
        name: r.name,
        bank: r.bank,
        tail: r.tail,
        tag: r.tag,
        color: r.color,
        memo: r.memo,
        active: r.state !== "归档",
      });
      if (x.type === "基金") {
        x.link = r.link === "none" ? "" : r.link;
        x.code = r.code;
        x.cost = r.cost === "" ? null : +r.cost;
        if (!id) {
          x.qty = +r.qty;
          x.nav = +r.nav;
          x.amount = round(x.qty * x.nav);
        }
      }
      Object.assign(e, { label: x.name, amount: x.amount, cur: x.cur });
    });
  });
  function show() {
    let r = data(),
      fund = (r.type || a.type) === "基金";
    $("specific").innerHTML = fund
      ? field("基金代码", "code", a.code, "text", "") +
        S(
          "关联银行卡",
          "link",
          [
            ["none", "暂不关联"],
            ...choices(banks().filter((b) => b.cur === (r.cur || a.cur))),
          ],
          a.link,
        ) +
        (id
          ? ""
          : N("已有份额（新申购请填 0）", "qty", 0, 0, "any") +
            N("单位净值", "nav", 1, 0, "any")) +
        N("剩余持仓总成本（选填）", "cost", a.cost ?? "", 0, ".01", false)
      : id
        ? "<p>余额变动请用收入、支出或校准。</p>"
        : N("期初余额", "amount", 0);
  }
  show();
  if (!id) F().type.onchange = F().cur.onchange = show;
}
function canArchive(a) {
  check(
    !db.accounts.some((b) => b.active && b.link === a.id) &&
      !db.plans.some((p) => [p.bank, p.fund].includes(a.id)),
    "有关联存款、基金或定投，请先解除关联",
  );
}
function removeAcc(id) {
  if (confirm("移除账户并保留流水？可在流水中撤销。"))
    record("移除账户", {}, (e) => {
      let a = A(id);
      canArchive(a);
      check(a.amount === 0, "移除前请先清空余额，或将账户归档");
      a.deleted = true;
      a.active = false;
      e.label = a.name;
      e.cur = a.cur;
    });
}
function plan(id = "") {
  let p = db.plans.find((x) => x.id === id) || {};
  if (!funds().length || !banks().length)
    return toast("请先建立基金和扣款账户");
  drawer(
    "定投计划",
    S("基金", "fund", choices(funds()), p.fund) +
      S("扣款账户", "bank", choices(banks()), p.bank) +
      N("每期金额（不含手续费）", "amount", p.amount, 0.01) +
      S("频率", "period", ["每月", "每周"], p.period) +
      field("下次执行", "next", p.next || local(), "date") +
      (id ? btn("删除计划", `removePlan('${id}')`, "danger") : ""),
    (r) =>
      save("定投计划", () => {
        check(A(r.fund).cur === A(r.bank).cur, "请选择同币种账户");
        db.plans = db.plans.filter((x) => x.id !== id);
        db.plans.push({
          ...r,
          id: id || uid(),
          amount: +r.amount,
          day: +r.next.slice(-2),
        });
      }),
  );
}
function removePlan(id) {
  if (confirm("删除计划？历史流水将保留。"))
    save("删除计划", () => (db.plans = db.plans.filter((p) => p.id !== id)));
}
function nextDate(p) {
  if (p.period === "每周") return plus(p.next, 7);
  let [y, m] = p.next.split("-").map(Number);
  return new Date(
    Date.UTC(
      y,
      m,
      Math.min(p.day, new Date(Date.UTC(y, m + 1, 0)).getUTCDate()),
    ),
  )
    .toISOString()
    .slice(0, 10);
}
const general = [
  "收入",
  "支出",
  "转账",
  "换汇",
  "校准",
  "存入定期",
  "申购",
  "赎回",
  "更新净值",
  "现金分红",
  "红利再投",
];
function deal(op, id = "", pid = "") {
  let p = db.plans.find((x) => x.id === pid),
    fund = [
      "申购",
      "赎回",
      "更新净值",
      "现金分红",
      "红利再投",
      "定投",
    ].includes(op),
    term = ["到期支取", "提前支取", "续存"].includes(op),
    list = fund
      ? funds()
      : term
        ? terms().filter((a) => a.id === id)
        : op === "到账"
          ? pending()
          : banks(),
    x = list.find((a) => a.id === id) || list[0];
  if (!x) {
    drawer(
      "开始记账",
      "<p>请先建立" + (fund ? "基金" : "现金或储蓄") + "账户。</p>",
      () => edit("", fund ? "基金" : "储蓄"),
      "新增账户",
    );
    return;
  }
  let transfer = ["转账", "换汇"].includes(op),
    buy = ["申购", "定投"].includes(op),
    sell = op === "赎回",
    nav = buy || sell || ["更新净值", "红利再投"].includes(op),
    other =
      transfer ||
      buy ||
      sell ||
      ["到账", "现金分红", "到期支取", "提前支取"].includes(op),
    dest = banks().filter(
      (a) =>
        a.id !== x.id && (op === "换汇" ? a.cur !== x.cur : a.cur === x.cur),
    ),
    termNew = ["存入定期", "续存"].includes(op),
    fee = transfer || buy || sell || op === "支出";
  let html =
    (general.includes(op) ? S("业务类型", "op", general, op) : "") +
    (p
      ? "<p>" + sym(x) + " · " + esc(A(p.bank)?.name) + "</p>"
      : S(
          fund ? "基金" : term ? "定期存款" : transfer ? "转出账户" : "账户",
          "a",
          choices(list),
          x.id,
        ));
  if (other && !p)
    html += dest.length
      ? S(buy ? "扣款账户" : "收款账户", "b", choices(dest), x.link)
      : "<div class=notice>请先新增" +
        (op === "换汇" ? "另一" : "同一") +
        "币种的收付款账户。" +
        btn("新增账户", "edit()") +
        "</div>";
  if (["收入", "支出"].includes(op))
    html +=
      field(
        "收支分类",
        "cat",
        op === "收入" ? "工资" : "日常消费",
        "text",
        "list=cats required",
      ) +
      "<datalist id=cats>" +
      options(
        op === "收入"
          ? ["工资", "利息", "退款", "奖金", "其他"]
          : ["日常消费", "餐饮", "交通", "房租", "购物", "其他"],
      ) +
      "</datalist>";
  if (nav)
    html += N("确认净值 · " + x.cur, "nav", x.nav || "", 0.00000001, "any");
  if (sell)
    html +=
      N("赎回份额 · 可用 " + x.qty, "qty", x.qty, 0.00000001, "any") +
      S("结算方式", "settle", ["在途，稍后到账", "立即到账"]);
  else if (!term && !["到账", "更新净值"].includes(op))
    html += N(
      (op === "校准"
        ? "实际余额"
        : buy
          ? "申购金额（不含手续费）"
          : op === "存入定期"
            ? "存款本金"
            : op === "红利再投"
              ? "再投红利"
              : "金额") +
        " · " +
        x.cur,
      "amount",
      p?.amount ?? (op === "校准" ? x.amount : ""),
      op === "校准" ? 0 : 0.01,
    );
  if (op === "换汇")
    html +=
      N(
        "成交汇率 · 每 1 " + x.cur + " 可兑换",
        "rate",
        round(x.cur === "HKD" ? db.fx : 1 / db.fx, 8),
        0.00000001,
        "any",
      ) + N("实际到账（留空按成交汇率）", "actual", "", 0.01, ".01", false);
  if (fee) html += N("手续费 · " + x.cur, "fee", 0);
  if (term)
    html += N(
      "实际利息 · " + x.cur,
      "interest",
      op === "提前支取" ? 0 : earn(x),
    );
  if (termNew)
    html +=
      field("存款名称", "name", term ? x.name : x.name + "定期") +
      N("年利率（%）", "rate", term ? x.rate : "", 0, "any") +
      field("到期日", "end", plus(local(), 365), "date") +
      S(
        "到期安排",
        "renew",
        ["转回活期", "标记续存"],
        x.renew ? "标记续存" : "转回活期",
      );
  html += dateInput() + note() + "<div class=preview id=preview></div>";
  drawer(
    op,
    html,
    (r) => {
      check(!other || p || r.b, "请先建立可用的关联账户");
      execute(op, { ...r, a: x.id, b: p?.bank || r.b }, pid);
    },
    "确认" + op,
  );
  let f = F();
  if (f.op) f.op.onchange = () => deal(f.op.value, x.id);
  if (f.a) f.a.onchange = () => deal(op, f.a.value);
  function preview() {
    let r = data(),
      m = +r.amount || 0,
      c = +r.fee || 0;
    $("preview").innerHTML = transfer
      ? "转出扣款 " +
        money(m + c, x.cur) +
        " → 到账 " +
        money(+r.actual || round(m * (+r.rate || 1)), A(r.b)?.cur || x.cur)
      : sell
        ? "预计到账 " + money(r.qty * r.nav - c, x.cur)
        : buy || op === "红利再投"
          ? "预计增加 " +
            round(m / r.nav, 6) +
            " 份 · " +
            (buy ? "扣款 " + money(m + c, x.cur) : "无现金扣款")
          : op === "更新净值"
            ? "更新后 " + money(x.qty * r.nav, x.cur)
            : termNew
              ? "预计利息 " +
                money(
                  ((((m || x.amount + +r.interest) * r.rate) / 100) *
                    days(r.date, r.end)) /
                    365,
                  x.cur,
                )
              : op === "校准"
                ? "校准差额 " + money(m - x.amount, x.cur)
                : "当前余额 " + money(x.amount, x.cur);
  }
  $("entry").oninput = preview;
  preview();
}
function execute(op, r, pid) {
  record(op, r, (e) => {
    let a = A(r.a),
      b = A(r.b),
      m = +r.amount || 0,
      c = +r.fee || 0,
      q = +r.qty || 0,
      n = +r.nav || 0,
      h = +r.interest || 0;
    check(
      a?.active &&
        (!r.b ||
          (b?.active &&
            a.id !== b.id &&
            (op === "换汇" ? a.cur !== b.cur : a.cur === b.cur))),
      "请检查账户和币种",
    );
    Object.assign(e, {
      label: a.name + (b ? " → " + b.name : ""),
      amount: m,
      cur: a.cur,
      fee: c,
      expense: base(c, a.cur),
      touch: [a.id],
    });
    let add = (x, v) => {
        x.amount = round(x.amount + v);
        check(x.amount >= 0, "账户余额不足");
      },
      income = (v) => (e.income = base(v, a.cur)),
      newAcc = (type, name, amount, link) => {
        let x = {
          id: uid(),
          type,
          name,
          amount,
          link,
          cur: a.cur,
          active: true,
          born: r.date,
        };
        db.accounts.push(x);
        return x;
      };
    switch (op) {
      case "收入":
        add(a, m);
        income(m);
        break;
      case "支出":
        add(a, -m - c);
        e.expense = base(m + c, a.cur);
        break;
      case "校准":
        e.amount = round(m - a.amount);
        a.amount = m;
        break;
      case "转账":
      case "换汇": {
        let v = +r.actual || round(m * (+r.rate || 1));
        check(v > 0, "到账金额过小");
        add(a, -m - c);
        add(b, v);
        e.detail =
          "实际到账 " + v + " " + b.cur + " · 实际汇率 " + round(v / m, 8);
        break;
      }
      case "更新净值":
        a.nav = n;
        a.amount = round(a.qty * n);
        e.amount = a.amount;
        e.detail = "净值 " + n;
        break;
      case "定投":
      case "申购":
      case "红利再投": {
        if (b) {
          add(b, -m - c);
          a.link = b.id;
          e.label = b.name + " → " + a.name;
          if (a.cost != null || !a.qty) a.cost = round((a.cost || 0) + m + c);
        } else income(m);
        let u = round(m / n, 6);
        check(u > 0, "份额不足");
        a.qty = round(a.qty + u, 6);
        a.nav = n;
        a.amount = round(a.qty * n);
        e.detail = "增加 " + u + " 份 · 净值 " + n;
        if (pid) {
          let p = db.plans.find((x) => x.id === pid);
          e.plan = clone(p);
          p.next = nextDate(p);
          e.next = p.next;
        }
        break;
      }
      case "赎回": {
        check(q <= a.qty, "赎回份额超过持仓");
        let v = round(q * n - c);
        check(v > 0, "到账应大于零");
        if (a.cost != null) a.cost = round(a.cost * (1 - q / a.qty));
        a.qty = round(a.qty - q, 6);
        a.nav = n;
        a.amount = round(a.qty * n);
        e.amount = round(q * n);
        a.link = b.id;
        if (r.settle === "立即到账") add(b, v);
        else newAcc("在途", a.name + " · 赎回", v, b.id);
        e.detail = r.settle + " · " + q + " 份 · 净值 " + n;
        break;
      }
      case "现金分红":
        add(b, m);
        income(m);
        a.link = b.id;
        break;
      case "到账":
      case "提前支取":
      case "到期支取":
        e.amount = round(a.amount + h);
        if (a.type === "定期") {
          check(
            r.date >= a.begin &&
              (op === "提前支取" ? r.date < a.end : r.date >= a.end),
            "请核对支取日期",
          );
          income(h);
        }
        add(b, e.amount);
        a.amount = 0;
        a.active = false;
        a.deleted = true;
        e.detail = "利息 " + h;
        break;
      case "存入定期":
      case "续存": {
        check(r.end > r.date && r.name.trim(), "请检查名称及到期日");
        let t;
        if (op === "续存") {
          check(r.date >= a.end, "尚未到期");
          t = a;
          add(t, h);
          income(h);
        } else {
          add(a, -m);
          t = newAcc("定期", r.name, m, a.id);
        }
        Object.assign(t, {
          begin: r.date,
          end: r.end,
          name: r.name,
          rate: +r.rate,
          renew: r.renew === "标记续存",
        });
        e.amount = t.amount;
        e.label = a.name + " → " + t.name;
        e.detail = "年利率 " + r.rate + "% · 到期 " + r.end;
        break;
      }
      default:
        throw Error("未知类型");
    }
  });
}
function settings() {
  return `<section><div class=row><h2>本机账本</h2>${badge("版本 " + rev)}</div><p>${db.migrated ? "已导入旧版记录" : "当前为本地账本"}　·　起始日 ${db.start}　·　${db.accounts.filter((a) => !a.deleted).length} 个手动账户　·　${db.legacy.length} 条旧记录</p><div class=bar>${btn("导出完整备份", "download('Wealth-'+local()+'.json',JSON.stringify(db,null,2))", "primary")}${btn("导入 V1 / V2 备份", "importFile('备份')", "")}${btn("恢复历史版本", "versions()", "")}</div><p class=hint>本机明文保存于 WealthInvestment / wealth.sqlite。导入完整备份将替换当前账本，旧版本仍可恢复。仅导入本人可信文件。</p></section><section><h2>港币与人民币</h2><div class=num>1 HKD = ${db.fx.toFixed(6)} CNY</div><p>${esc(db.src)}</p><div class=bar>${btn("刷新日参考价", "rate()", "primary")}${btn("手动汇率", "manualRate()", "")}${btn(apiKey ? "停止报价" : "接入盘中报价", "live()", "")}</div><p class=hint>手动刷新 Frankfurter 日参考汇率。可选 Twelve Data 每分钟报价，需要自己的 API Key，仅在本窗口内存中保留。联网失败保留原值。外部接口不接收账户信息。</p></section><section><h2>同花顺只读快照</h2><p>自动同步仅替换证券，保留本地流水。下方为手动导入备用入口。</p><div class=bar>${btn("导出样本", "download('snapshot.json',JSON.stringify(db.stocks,null,2))", "")}${btn("更新证券快照", "importFile('快照')", "")}</div></section><section><h2>本地服务</h2><p>仅监听本机 127.0.0.1。所有记账操作仅写入本地，不会向银行或券商提交交易。</p>${btn("退出本地服务", "quit()", "danger")}</section>`;
}
function download(n, s, m = "application/json") {
  let a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([s], { type: m }));
  a.download = n;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}
function importFile(t) {
  let f = $("file");
  f.value = "";
  f.onchange = async () => {
    if (!f.files.length) return;
    try {
      let v = JSON.parse((await f.files[0].text()).trim());
      check(
        t === "快照" ? Array.isArray(v) : Array.isArray(v.accounts || v.manual),
        "请检查文件类型",
      );
      previewImport(t, v);
    } catch (e) {
      alert(e.message);
    }
  };
  f.click();
}
async function versions() {
  let v = await api("history");
  drawer(
    "恢复历史版本",
    S(
      "选择保存点",
      "id",
      v.map(([i, r, t]) => [i, "#" + i + " " + t + " " + r]),
    ) + "<p>恢复整本数据，当前版本也会保留。</p>",
    (r) => {
      if (confirm("确认恢复？")) {
        stopLive();
        save("恢复", () => {}, "restore", { id: r.id });
      }
    },
    "恢复此版本",
  );
}
function setRate(v, src) {
  check(v > 0 && v < 10, "请核对汇率");
  return save("更新汇率", () => {
    db.fx = v;
    db.src = src;
    db.rates = db.rates.filter((x) => x[0] !== local());
    db.rates.push([local(), v]);
  });
}
function manualRate() {
  drawer(
    "手动汇率",
    N("1 港币折合人民币", "fx", db.fx, 0.00000001, "any"),
    (r) => {
      stopLive();
      setRate(+r.fx, "手动 · " + stamp());
    },
  );
}
function stopLive() {
  clearInterval(auto);
  apiKey = "";
}
function live() {
  if (apiKey) {
    stopLive();
    render();
    return;
  }
  drawer(
    "Twelve Data",
    field("API Key", "api", "", "password", "required autocomplete=off"),
    (r) => {
      apiKey = r.api.trim();
      $("dlg").close();
      render();
      auto = setInterval(() => rate(true), 60000);
      rate(true);
    },
  );
}
async function rate(l = false) {
  if (!l) stopLive();
  let k = apiKey,
    old = rev;
  try {
    let r = await (
      await fetch(
        l
          ? "https://api.twelvedata.com/exchange_rate?symbol=HKD%2FCNY&apikey=" +
              encodeURIComponent(k)
          : "https://api.frankfurter.dev/v2/rate/HKD/CNY",
        { signal: AbortSignal.timeout(10000), referrerPolicy: "no-referrer" },
      )
    ).json();
    if (k !== apiKey || rev !== old || busy || $("dlg").open) return;
    check(l || (r.base === "HKD" && r.quote === "CNY" && r.date), "报价错误");
    await setRate(
      +r.rate,
      l ? "Twelve Data · " + stamp() : "Frankfurter · " + r.date,
    );
  } catch {
    stopLive();
    render();
    toast("刷新失败，原汇率已保留");
  }
}
async function quit() {
  if (confirm("退出服务？再次双击启动文件可重新打开。")) {
    stopLive();
    await api("quit", {});
    document.body.innerHTML = "<main>本地服务已关闭，可关闭此窗口。</main>";
  }
}
let daily = [],
  runs = [],
  lastOK = null;
function syncBar() {
  let bad = runs[0]?.[1] === "失败",
    stamp =
      db.stocks.find((x) => /^20[0-9]{2}-/.test(x.sync))?.sync ||
      db.stocks[0]?.sync,
    stale = stamp?.slice(0, 10) < local();
  return `<div class="row space" id=syncBar><div>${badge(bad ? "检查失败 · 保留旧数据" : lastOK ? "最近检查成功" : "尚未检查")} <small>本机 ${esc(runs[0]?.[0] || "—")}　·　股票上游 ${esc(stamp || "未知")}${stale ? "（非今日）" : ""}</small></div>${btn("同步与快照 →", "go(6)")}</div>`;
}
function syncPanel() {
  return `<section><div class=row><h2>同花顺自动同步</h2>${btn("读取本机最新记录", "refreshLedger()", "mini")}</div><p>最近成功 ${esc(lastOK || "暂无")}　·　最近检查 ${esc(runs[0]?.[1] || "暂无")}</p><small>读取时间由本机 Codex 定时任务设置。需电脑唤醒、Codex 可运行且 MCP 已授权。手机打开投资账本后，上游时间才可能变化。此处刷新只读取 SQLite。</small>${table(
    "证券账户|上游同步时间|行情日期",
    db.stocks.map((a) => [
      esc(a.name),
      esc(a.sync),
      esc(iso(a.trend.at(-1)[0])),
    ]),
  )}<details><summary>最近同步日志</summary>${table(
    "检查时间|状态|说明|版本",
    runs.map((r) => r.map(esc)),
  )}</details></section><section><div class=row><h2>每日资产快照 · ${daily.length} 天</h2><div class=bar>${btn("导出快照历史", "download('Daily-'+local()+'.json',JSON.stringify(daily,null,2))")}${btn("保存今日快照", "save('今日快照',()=>{},'snapshot')", "primary")}</div></div><p class=hint>按电脑本地日期，每天保留最后一次记录。快照锁定当时账本汇率，缺失日不补造。每个版本保留完整账户明细。历史表独立于账本 JSON，请另行备份 SQLite。</p>${table(
    "快照时间|总资产 CNY|较上次变化|汇率|版本",
    daily
      .slice(-31)
      .reverse()
      .map((r, i) => {
        let prev = daily[daily.length - 2 - i];
        return [
          esc(r.time),
          money(r.total, "CNY"),
          prev ? money(r.total - prev.total, "CNY") : "—",
          esc(r.fx),
          esc(r.rev),
        ];
      }),
  )}</section>`;
}
async function refreshLedger(force = true) {
  if (
    !db ||
    busy ||
    $("dlg").open ||
    (!force &&
      (document.hidden ||
        document.activeElement?.matches("input,select,textarea")))
  )
    return;
  let before = rev;
  try {
    let st = await api("status");
    if (
      !force &&
      st.rev === rev &&
      st.runs[0]?.[0] === runs[0]?.[0] &&
      st.daily.at(-1)?.time === daily.at(-1)?.time
    )
      return;
    let fresh = await api("state");
    if (!busy && before === rev && !$("dlg").open) {
      accept(fresh);
      if (force) toast("本机账本已刷新");
    }
  } catch {
    if (force) toast("本地服务不可用，请重新启动");
  }
}
setInterval(() => refreshLedger(false), 30000);
document.addEventListener("visibilitychange", () => refreshLedger(false));

api("state")
  .then((state) => {
    if (location.hash === "#iphone") page = 6;
    accept(state);
  })
  .catch((e) => ($("app").textContent = "打开失败：" + e.message));
function breakdown() {
  let b = sum(banks().map(val)),
    f = sum(funds().map(val)),
    t = sum(terms().map(val)),
    p = sum(pending().map(val)),
    s = totalStock(),
    cs = sum(db.stocks.map((a) => a.cash)),
    v = b + f + t + p + s,
    es = valid().filter((e) => e.date.startsWith(local().slice(0, 7))),
    [i, o] = flow(es),
    fees = sum(es.map((e) => e.fee * (e.cur === "HKD" ? e.fx : 1))),
    chart = (rs, total) =>
      rs
        .map(
          ([label, value], j) =>
            "<div class=row><span>" +
            label +
            "</span><span>" +
            M(value) +
            "　<small>" +
            pct(value, total) +
            '</small></span></div><div class=track><i style="background:' +
            colors[j] +
            ";width:" +
            pct(value, total) +
            '"></i></div>',
        )
        .join("");
  return `<div class=grid><section><h2>资金流动性</h2><p class=hint>证券可用资金单列，实际可提现金额以券商为准。</p>${chart(
    [
      ["现金与活期", b],
      ["证券可用", cs],
      ["需变现 · 证券及基金", s - cs + f],
      ["定期存款", t],
      ["在途资金", p],
    ],
    v,
  )}</section><section><div class=row><h2>本月收支</h2>${btn("明细 →", "go(2);from=local().slice(0,7)+'-01';render()")}</div><p class=hint>不含内部转账、申购赎回本金和余额校准。百分比为各项占总收支的比重。</p>${chart(
    [
      ["收入（含分红及利息）", i],
      ["支出（不含手续费）", Math.max(0, o - fees)],
      ["手续费", fees],
    ],
    i + o,
  )}<hr><div class=row><b>本月结余</b><b>${signed(i - o)}</b></div></section></div>`;
}
function previewImport(t, v) {
  let stock = t === "快照",
    a = stock ? v : (v.accounts || v.manual).filter((x) => !x.deleted),
    rows = a.map((x) => [
      esc(x.name),
      stock ? "证券" : esc(x.type),
      stock ? money(x.total, "CNY") : money(x.amount, x.cur),
      stock ? "只读" : x.active ? "正常" : "归档",
    ]);
  drawer(
    "导入前核对",
    `<p>${stock ? "仅替换同花顺快照，保留手动账户。" : "将替换当前完整账本。系统保留恢复版本，不合并两份流水。"}</p>${stock ? "" : "<p>" + a.length + " 个手动账户 · " + (v.events?.length || 0) + " 条流水 · " + (v.log || v.legacy || []).length + " 条旧版记录<br>1 HKD = " + esc(v.fx) + " CNY</p>"}${table("名称|类别|原币余额|状态", rows)}<p class=hint>请核对数量及余额。若旧版账户缺失，请取消并回到录入时使用的浏览器重新导出。</p>`,
    () => {
      stopLive();
      page = 6;
      save("导入" + t, () => {}, "import", { data: v });
    },
    "确认替换并导入",
  );
}

let chartAccount = 0,
  chartMonth = "",
  rankMetric = 0,
  chartFocus = "";
function pnlDays() {
  let byDay = new Map();
  db.stocks.forEach((a, i) => {
    if (chartAccount && chartAccount !== i + 1) return;
    for (let [d, , v] of a.trend) {
      let k = iso(d);
      byDay.set(k, (byDay.get(k) || 0) + Number(v));
    }
  });
  return [...byDay]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([d, v]) => [d, round(v)]);
}
function bars(items) {
  let max = Math.max(1, ...items.map((x) => Math.abs(x[1])));
  return items
    .map(
      ([n, v, info]) =>
        `<div class=wiBar><div>${esc(n)}<small>${esc(info)}</small></div><div class=wiAxis><i style="width:${(49 * Math.abs(v)) / max}%;${v < 0 ? "right:50%;background:#cd7459" : "left:50%"}"></i></div><b>${signed(v)}</b></div>`,
    )
    .join("");
}
function pickChartDay(d) {
  chartFocus = d;
  let row = pnlDays().find((r) => r[0] === d);
  if (!row) return;
  $("wiFocus").innerHTML =
    "<b>" +
    esc(d) +
    "</b>　" +
    signed(row[1]) +
    "　" +
    db.stocks
      .map((a, i) => {
        if (chartAccount && chartAccount !== i + 1) return "";
        let r = a.trend.find((t) => iso(t[0]) === d);
        return r ? esc(a.name) + " " + signed(+r[2]) : "";
      })
      .join(" ");
  document
    .querySelectorAll(".wiDay")
    .forEach((x) => x.classList.toggle("focus", x.dataset.date === d));
}
function pnlPanel() {
  if (!pnlDays().length) return "";
  let ds = pnlDays(),
    months = Array.from(new Set(ds.map((r) => r[0].slice(0, 7))));
  if (!months.includes(chartMonth)) chartMonth = months.at(-1);
  let daysIn = ds.filter((r) => r[0].startsWith(chartMonth)),
    max = Math.max(1, ...daysIn.map((r) => Math.abs(r[1]))),
    start = chartMonth + "-01",
    offset = (new Date(start).getUTCDay() + 6) % 7,
    end = new Date(
      Date.UTC(+start.slice(0, 4), +start.slice(5, 7), 0),
    ).getUTCDate(),
    gain = sum(daysIn.map((r) => r[1])),
    focus = daysIn.find((r) => r[0] === chartFocus) || daysIn.at(-1);
  return `<section><div class=row><h2>证券盈亏日历</h2><div class=bar><select class=mini aria-label=证券账户 onchange="chartAccount=+this.value;render()">${options([[0, "全部证券"], ...db.stocks.map((a, i) => [i + 1, a.name])], chartAccount)}</select><select class=mini aria-label=盈亏月份 onchange="chartMonth=this.value;render()">${options(months, chartMonth)}</select></div></div><p>本月已记录 ${signed(round(gain))}　<small>盈利 ${daysIn.filter((r) => r[1] > 0).length} 天 · 亏损 ${daysIn.filter((r) => r[1] < 0).length} 天</small></p><div class=wiCal>${[..."一二三四五六日"].map((x) => "<small>" + x + "</small>").join("")}${"<i></i>".repeat(offset)}${Array.from(
    { length: end },
    (_, j) => {
      let d = plus(start, j),
        r = daysIn.find((x) => x[0] === d);
      if (!r) return "<span>" + (j + 1) + "</span>";
      let v = r[1];
      return `<button class="wiDay ${d === focus[0] ? "focus" : ""}" data-date="${d}" onclick="pickChartDay(this.dataset.date)" style="background:rgba(${v > 0 ? "22,148,106" : v < 0 ? "216,105,72" : "135,152,156"},${0.09 + (0.47 * Math.abs(v)) / max})">${j + 1}${v > 0 ? "+" : v < 0 ? "−" : ""}</button>`;
    },
  ).join(
    "",
  )}</div><div id=wiFocus class=hint aria-live=polite>${focus[0]}　${signed(focus[1])}　点日期查看账户明细</div><small>空白底表示无记录 · 深浅按当月盈亏绝对值</small></section>`;
}
function monthly() {
  if (!pnlDays().length) return "";
  let ds = pnlDays(),
    groups = Object.groupBy(ds, (r) => r[0].slice(0, 7)),
    rs = Object.entries(groups)
      .map(([k, v]) => [k, round(sum(v.map((r) => r[1]))), v.length + " 天"])
      .reverse();
  return `<section><div class=row><h2>月度证券盈亏</h2>${badge(db.stocks[chartAccount - 1]?.name || "全部证券")}</div><p class=hint>${ds[0][0]} 至 ${ds.at(-1)[0]} · 按账本每日盈亏加总</p>${bars(rs)}<hr><div class=row>记录期合计<b>${signed(round(sum(rs.map((r) => r[1]))))}</b></div><small>首尾月份可能不完整，港币显示按当前汇率折算。</small></section>`;
}
function positionCharts() {
  let hs = db.stocks.flatMap((a) =>
      a.hold.map((h) => [h[1], +h[4], +h[5], a.name]),
    ),
    total = sum(hs.map((h) => h[1])),
    vals = hs
      .map((h) => [
        h[0],
        h[rankMetric ? 1 : 2],
        rankMetric ? pct(h[1], total) : h[3],
      ])
      .sort((a, b) => b[1] - a[1]);
  return `<div class=grid><section><div class=row><h2>个股及 ETF</h2>${seg(["浮盈亏", "持仓市值"], rankMetric, "rankMetric")}</div><p class=hint>${rankMetric ? "占全部证券持仓市值的比例" : "当前持仓浮盈亏，不含已卖出品种"}</p>${bars(vals) || empty("暂无持仓")}</section><section><h2>证券账户仓位</h2><p class=hint>深绿为持仓，浅色为可用资金</p>${db.stocks
    .map((a) => {
      let v = a.total - a.cash;
      return `<div class=row><b>${esc(a.name)}</b>${pct(v, a.total)}</div><div class=wiStack><i style="width:${pct(v, a.total)}"></i></div><div class="row hint"><span>持仓 ${M(v)}</span><span>可用 ${M(a.cash)}</span></div>`;
    })
    .join("")}</section></div>`;
}
function fundCompare(f) {
  if (!f.length) return "";
  let max = Math.max(
    1,
    ...f.flatMap((a) => [val(a), base(a.cost || 0, a.cur)]),
  );
  return (
    "<section><h2>基金成本与市值</h2><p class=hint>同一比例尺 · 灰蓝为剩余成本，绿色为当前市值</p>" +
    f
      .map(
        (a) =>
          "<h3>" +
          esc(a.name) +
          "</h3>" +
          [
            ["成本", a.cost == null ? null : base(a.cost, a.cur)],
            ["市值", val(a)],
          ]
            .map(
              ([k, x]) =>
                "<div class=wiBar><span>" +
                k +
                '</span><div class=wiStack><i style="background:' +
                (k === "成本" ? "#859bb2" : "#17866c") +
                ";width:" +
                pct(x || 0, max) +
                '"></i></div><b>' +
                (x == null ? "未填写" : M(x)) +
                "</b></div>",
            )
            .join(""),
      )
      .join("") +
    "</section>"
  );
}
function flowsChart(es) {
  let tally = new Map();
  for (let e of es) {
    if (e.void || !["转账", "换汇"].includes(e.type)) continue;
    let x = tally.get(e.label) || [0, 0];
    x[0] += e.amount * (e.cur === "HKD" ? e.fx : 1);
    x[1]++;
    tally.set(e.label, x);
  }
  if (!tally.size) return "";
  let max = Math.max(...[...tally.values()].map((x) => x[0]));
  return (
    "<details open><summary>账户间资金流向 · 按筛选结果</summary><small>按转出本金计，不含手续费，不计入收支</small>" +
    [...tally]
      .sort((a, b) => b[1][0] - a[1][0])
      .map(
        ([k, [v, n]]) =>
          "<div class=row><span>" +
          esc(k) +
          "　<small>" +
          n +
          " 笔</small></span>" +
          M(v) +
          "</div>" +
          track(v, max),
      )
      .join("") +
    "</details>"
  );
}
async function mobilePanel() {
  let el = $("mobilePanel");
  if (!el) return;
  try {
    let s = await api("mobile");
    el.innerHTML = `<div class=row><h2>iPhone · 手动记账与资产看板</h2>${badge(s.enabled ? "已开启 · 等待云盘同步" : "尚未连接")}</div><p>${esc(s.message)}</p><ol><li>在 iPhone 安装 <a href="https://apps.apple.com/app/id1405459188" target=_blank rel=noopener>Scriptable</a>，开启 iCloud 云盘和 Scriptable 的 iCloud 权限。打开一次应用，创建一个临时脚本以生成文件夹。</li><li>在 Windows 安装 <a href="https://apps.microsoft.com/detail/9pktq5699m62" target=_blank rel=noopener>iCloud</a>，登录同一 Apple 账户，开启云盘。将其中的 Scriptable 文件夹设为始终保留在此设备上。</li><li>在下方确认该文件夹路径，开启后在 iPhone 的 Scriptable 中运行 WealthMobile，首次输入配对码。</li></ol><label>Scriptable 文件夹 · ${s.found ? "已找到" : "未检测到，请安装或修改路径"}<input id=cloudPath value="${esc(s.path)}"></label><div class=bar>${s.enabled ? btn("立即检查", "phoneAction('refresh')", "primary") + btn("查看配对码", "phoneAction('key')", "") + btn("暂停", "phoneAction('pause')", "danger") : btn("开启并生成配对码", "phoneAction('enable')", "primary")}${btn("重新检测", "mobilePanel()")}</div><p class=hint>只将加密的资产摘要、持仓、最近 80 笔有效流水、近 60 天资产总额和手机记账记录写入你的 iCloud。主库与配对码留在本机。电脑端运行时每 20 秒检查本地目录，云盘另有传输延迟。关闭服务后，手机可用缓存并暂存收支。</p>${
      s.history.length
        ? table(
            "处理时间|手机入账状态",
            s.history.map((r) => r.map(esc)),
          )
        : ""
    }`;
  } catch {
    el.textContent = "请重新启动 Wealth&Investment 以启用手机版。";
  }
}
async function phoneAction(action) {
  if (
    action === "enable" &&
    !confirm(
      "确认将手机脚本和加密后的资产数据写入选定的私人 iCloud 文件夹？请勿选择共享目录。",
    )
  )
    return;
  try {
    let s = await api("mobile", { action, folder: $("cloudPath").value });
    if (action === "enable") s = await api("mobile", { action: "key" });
    if (s.key)
      drawer(
        "iPhone 配对码",
        '<p>请在自己的 iPhone 上输入，勿分享或存入云盘。关闭后仍可在本机查看。</p><input readonly style="width:100%;font:14px monospace" onclick="this.select()" value="' +
          esc(s.key) +
          '"><p class=break style="font:21px/1.8 monospace;word-break:break-all">' +
          esc(s.key.match(/.{1,4}/g).join(" ")) +
          "</p><small>分组仅供核对，输入时无需空格。暂停不会撤回云端文件。</small>",
        () => $("dlg").close(),
        "完成",
      );
    await mobilePanel();
    if (action === "refresh") await refreshLedger(true);
  } catch (e) {
    alert(e.message);
  }
}
