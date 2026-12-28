const ISSUE_LABELS = {
  collision_bodywork: 'פחחות ותאונה',
  glass_repair: 'שמשות',
  paint_detaling: 'צבע ודיטיילינג',
  insurance_claim: 'תביעת ביטוח',
  general_inquiry: 'בירור כללי',
};

const URGENCY_LABELS = {
  high: 'דחוף',
  medium: 'בינוני',
  low: 'רגיל',
};

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('he-IL', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(d);
}

export function renderDashboardHtml({ model }) {
  const issueMapJson = JSON.stringify(ISSUE_LABELS);
  const urgencyMapJson = JSON.stringify(URGENCY_LABELS);

  return `<!doctype html>
<html lang="he" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>מוסך המבריק · EV Triage Studio</title>
  <style>
    :root {
      --bg: #070b12;
      --panel: rgba(17, 24, 39, 0.82);
      --panel-2: #0f172a;
      --line: rgba(148, 163, 184, 0.16);
      --text: #f8fafc;
      --muted: #94a3b8;
      --electric: #38bdf8;
      --tesla-red: #ef4444;
      --amber: #f59e0b;
      --ok: #22c55e;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      color: var(--text);
      font-family: "Heebo", system-ui, -apple-system, sans-serif;
      background:
        radial-gradient(900px 420px at 85% -10%, rgba(56, 189, 248, 0.16), transparent 60%),
        radial-gradient(700px 380px at 10% 0%, rgba(239, 68, 68, 0.10), transparent 55%),
        var(--bg);
    }
    .container { max-width: 1040px; margin: 0 auto; padding: 28px 20px 56px; }
    .topbar {
      display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 16px;
      padding: 18px 22px; border: 1px solid var(--line); border-radius: 18px;
      background: var(--panel); backdrop-filter: blur(14px);
    }
    .brand { display: flex; align-items: center; gap: 14px; }
    .mark {
      width: 42px; height: 42px; border-radius: 12px; display: grid; place-items: center;
      background: linear-gradient(135deg, rgba(56,189,248,.22), rgba(239,68,68,.18));
      border: 1px solid rgba(56,189,248,.35); font-weight: 800; letter-spacing: .04em;
    }
    h1 { margin: 0; font-size: 1.2rem; font-weight: 700; }
    .subtitle { color: var(--muted); font-size: 0.85rem; margin-top: 2px; }
    .status-group { display: flex; align-items: center; gap: 10px; }
    .live-pill {
      display: inline-flex; align-items: center; gap: 8px; padding: 7px 12px;
      border-radius: 999px; border: 1px solid rgba(34,197,94,.35);
      background: rgba(34,197,94,.1); font-size: 0.8rem; color: #bbf7d0;
    }
    .dot {
      width: 8px; height: 8px; border-radius: 50%; background: var(--ok);
      box-shadow: 0 0 0 0 rgba(34,197,94,.7); animation: pulse 2s infinite;
    }
    @keyframes pulse {
      0% { box-shadow: 0 0 0 0 rgba(34,197,94,.65); }
      70% { box-shadow: 0 0 0 8px rgba(34,197,94,0); }
      100% { box-shadow: 0 0 0 0 rgba(34,197,94,0); }
    }
    .btn {
      cursor: pointer; color: var(--text); background: var(--panel-2);
      border: 1px solid var(--line); border-radius: 10px; padding: 8px 13px; font-size: 0.84rem;
    }
    .btn:hover { border-color: rgba(56,189,248,.5); }
    .kpis {
      display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-top: 16px;
    }
    .kpi {
      padding: 16px 18px; border-radius: 16px; border: 1px solid var(--line);
      background: var(--panel);
    }
    .kpi-label { color: var(--muted); font-size: 0.8rem; }
    .kpi-val { font-size: 1.7rem; font-weight: 800; margin-top: 4px; font-variant-numeric: tabular-nums; }
    .controls {
      display: flex; flex-wrap: wrap; gap: 10px; justify-content: space-between;
      margin: 18px 0 14px;
    }
    .chips { display: flex; flex-wrap: wrap; gap: 8px; }
    .chip {
      cursor: pointer; border: 1px solid var(--line); background: var(--panel);
      color: var(--muted); padding: 7px 13px; border-radius: 999px; font-size: 0.83rem;
    }
    .chip.active { color: var(--text); border-color: var(--electric); background: rgba(56,189,248,.14); }
    .search {
      min-width: 240px; padding: 8px 13px; border-radius: 10px;
      border: 1px solid var(--line); background: var(--panel); color: var(--text); font-size: 0.86rem;
    }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(310px, 1fr)); gap: 14px; }
    .card {
      position: relative; overflow: hidden; padding: 18px; border-radius: 16px;
      border: 1px solid var(--line); background: var(--panel);
      display: flex; flex-direction: column; gap: 10px;
    }
    .card.u-high { border-top: 3px solid var(--tesla-red); }
    .card.u-medium { border-top: 3px solid var(--amber); }
    .card.u-low { border-top: 3px solid var(--ok); }
    .card-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
    .ticket-id { font-weight: 700; font-size: 0.96rem; }
    .time { color: var(--muted); font-size: 0.78rem; }
    .model { font-size: 1.04rem; font-weight: 700; color: var(--electric); }
    .summary { margin: 0; color: #e2e8f0; font-size: 0.92rem; line-height: 1.55; }
    .tags { display: flex; flex-wrap: wrap; gap: 6px; margin-top: auto; padding-top: 4px; }
    .tag {
      font-size: 0.76rem; padding: 4px 10px; border-radius: 999px;
      background: var(--panel-2); border: 1px solid var(--line); color: #cbd5e1;
    }
    .tag.high { border-color: rgba(239,68,68,.5); color: #fecaca; background: rgba(239,68,68,.12); }
    .tag.flag { border-color: rgba(56,189,248,.45); color: #bae6fd; background: rgba(56,189,248,.12); }
    .empty {
      grid-column: 1 / -1; text-align: center; padding: 44px 20px;
      border: 1px dashed var(--line); border-radius: 16px; color: var(--muted);
    }
    @media (max-width: 760px) { .kpis { grid-template-columns: repeat(2, 1fr); } }
  </style>
</head>
<body>
  <div class="container">
    <header class="topbar">
      <div class="brand">
        <div class="mark">M</div>
        <div>
          <h1>מוסך המבריק · באר שבע</h1>
          <div class="subtitle">WhatsApp AI Triage · מודל ${escapeHtml(model)}</div>
        </div>
      </div>
      <div class="status-group">
        <div class="live-pill"><span class="dot"></span>LIVE</div>
        <button class="btn" id="refreshBtn" type="button">רענן עכשיו</button>
      </div>
    </header>

    <section class="kpis" id="kpis">
      <div class="kpi"><div class="kpi-label">סה״כ פניות</div><div class="kpi-val" id="kpiTotal">-</div></div>
      <div class="kpi"><div class="kpi-label">דחיפות גבוהה</div><div class="kpi-val" id="kpiHigh">-</div></div>
      <div class="kpi"><div class="kpi-label">נדרש שמאי</div><div class="kpi-val" id="kpiAppraiser">-</div></div>
      <div class="kpi"><div class="kpi-label">רכב חלופי</div><div class="kpi-val" id="kpiLoaner">-</div></div>
    </section>

    <section class="controls">
      <div class="chips" id="chips">
        <button class="chip active" data-filter="all">הכל</button>
        <button class="chip" data-filter="high">דחוף</button>
        <button class="chip" data-filter="appraiser">שמאי</button>
        <button class="chip" data-filter="loaner">רכב חלופי</button>
      </div>
      <input class="search" id="searchInput" type="search" placeholder="חיפוש לפי דגם, טלפון או תקציר..." />
    </section>

    <main class="grid" id="ticketsGrid"></main>
  </div>

  <script>
    const ISSUE_LABELS = ${issueMapJson};
    const URGENCY_LABELS = ${urgencyMapJson};
    const esc = ${escapeHtml.toString()};
    const fmtDate = ${formatDate.toString()};

    let state = { tickets: [], stats: {}, filter: 'all', q: '' };

    function render() {
      const { total = 0, highUrgency = 0, appraiser = 0, loanerCar = 0 } = state.stats || {};
      document.getElementById('kpiTotal').textContent = total;
      document.getElementById('kpiHigh').textContent = highUrgency;
      document.getElementById('kpiAppraiser').textContent = appraiser;
      document.getElementById('kpiLoaner').textContent = loanerCar;

      const q = state.q.trim().toLowerCase();
      const filtered = (state.tickets || []).filter((t) => {
        if (state.filter === 'high' && t.urgency !== 'high') return false;
        if (state.filter === 'appraiser' && !t.needsAppraiser) return false;
        if (state.filter === 'loaner' && !t.needsLoanerCar) return false;
        if (!q) return true;
        return [t.id, t.from, t.carModel, t.issueType, t.summary]
          .some((v) => String(v ?? '').toLowerCase().includes(q));
      });

      const grid = document.getElementById('ticketsGrid');
      if (!filtered.length) {
        grid.innerHTML = '<div class="empty">אין פניות התואמות לסינון הנוכחי.</div>';
        return;
      }

      grid.innerHTML = filtered.map((t) => {
        const issueLabel = ISSUE_LABELS[t.issueType] || t.issueType;
        const urgencyLabel = URGENCY_LABELS[t.urgency] || t.urgency;
        return \`
          <article class="card u-\${esc(t.urgency)}">
            <div class="card-head">
              <span class="ticket-id">פנייה #\${esc(t.id)} · \${esc(t.from)}</span>
              <span class="time" title="\${esc(t.createdAt)}">\${esc(fmtDate(t.createdAt))}</span>
            </div>
            <div class="model">\${esc(t.carModel)}</div>
            <p class="summary">\${esc(t.summary)}</p>
            <div class="tags">
              <span class="tag" title="\${esc(t.issueType)}">\${esc(issueLabel)}</span>
              <span class="tag \${t.urgency === 'high' ? 'high' : ''}">דחיפות: \${esc(urgencyLabel)}</span>
              \${t.needsAppraiser ? '<span class="tag flag">שמאי</span>' : ''}
              \${t.needsLoanerCar ? '<span class="tag flag">רכב חלופי</span>' : ''}
            </div>
          </article>
        \`;
      }).join('');
    }

    async function loadTickets() {
      try {
        const res = await fetch('/tickets?includeStats=1', { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        state.tickets = data.tickets || [];
        state.stats = data.stats || {};
        render();
      } catch (_) {}
    }

    document.getElementById('chips').addEventListener('click', (e) => {
      const btn = e.target.closest('.chip');
      if (!btn) return;
      document.querySelectorAll('.chip').forEach((c) => c.classList.remove('active'));
      btn.classList.add('active');
      state.filter = btn.dataset.filter;
      render();
    });

    document.getElementById('searchInput').addEventListener('input', (e) => {
      state.q = e.target.value;
      render();
    });

    document.getElementById('refreshBtn').addEventListener('click', loadTickets);

    loadTickets();
    setInterval(loadTickets, 15000);
  </script>
</body>
</html>`;
}
