/* MistyNote Admin — Shipping + Pulse (mobile-first) */

const SUPABASE_URL = 'https://rhmknjlxddxkfybcfgjj.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJobWtuamx4ZGR4a2Z5YmNmZ2pqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Njk0MzM4OTgsImV4cCI6MjA4NTAwOTg5OH0.dNBxXmIdYAxJT-bt1WWcO62Nobt8aDLTRdnrs5g1CCI';

const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let currentUser = null;
let currentSection = 'shipping';
let shipTab = 'pending';
let pulseTab = 'overview';
let marketFilter = 'open';
let pendingRequests = [];
let shippedOrders = [];
let activeRequestId = null;
let activeOrderId = null;
let resolveSelectedOpt = null;
let resolvePredCache = null;

// ── Auth ──────────────────────────────────────────────────
(async () => {
  try {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) { location.href = 'index.html'; return; }

    const { data: staff, error: staffErr } = await sb
      .from('admin_staff').select('id').eq('user_id', session.user.id).maybeSingle();

    if (staffErr || !staff) {
      await sb.auth.signOut();
      location.href = 'index.html';
      return;
    }

    currentUser = session.user;
    document.getElementById('staff-email').textContent = session.user.email || '—';
    loadShipping();
  } catch (err) {
    console.error(err);
    document.getElementById('main').innerHTML =
      `<div class="empty"><div class="empty-icon">⚠️</div>Failed to init: ${esc(err.message)}</div>`;
  }
})();

document.getElementById('signout-btn').onclick = async () => {
  await sb.auth.signOut();
  location.href = 'index.html';
};

// ── Helpers ───────────────────────────────────────────────
function esc(s) {
  const d = document.createElement('div');
  d.textContent = s ?? '';
  return d.innerHTML;
}
function toast(msg, type = 'success') {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = 'toast ' + type;
  el.classList.remove('hidden');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.add('hidden'), 3200);
}
function timeAgo(dateStr) {
  if (!dateStr) return '—';
  const diff = Date.now() - new Date(dateStr).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 60) return m + 'm ago';
  const h = Math.floor(m / 60);
  if (h < 24) return h + 'h ago';
  return Math.floor(h / 24) + 'd ago';
}
function fmtMP(n) {
  const x = Number(n) || 0;
  return x.toFixed(2).replace(/\.00$/, '') + ' MP';
}
function fmtTime(ts) {
  if (!ts) return '—';
  return new Date(ts).toLocaleString();
}
function toLocalInput(d) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
function statusBadge(pred) {
  if (pred.status === 'resolved') return '<span class="badge badge-resolved">Resolved</span>';
  if (pred.status === 'open' && new Date(pred.closes_at) > Date.now())
    return '<span class="badge badge-open">Open</span>';
  return '<span class="badge badge-closed">Closed</span>';
}

// ── Section / tabs ────────────────────────────────────────
function switchSection(name) {
  currentSection = name;
  document.querySelectorAll('.section-tab').forEach(t =>
    t.classList.toggle('active', t.dataset.section === name));
  document.querySelectorAll('.section').forEach(s =>
    s.classList.toggle('active', s.id === 'section-' + name));
  if (name === 'analytics') loadAnalytics();
  if (name === 'shipping') loadShipping();
  if (name === 'pulse') refreshPulse();
  if (name === 'moderation') loadModeration();
  if (name === 'verify') loadVerify();
}

function setShipTab(tab) {
  shipTab = tab;
  document.querySelectorAll('#ship-tabs .sub-tab').forEach(t =>
    t.classList.toggle('active', t.dataset.tab === tab));
  renderShipping();
}

function setPulseTab(tab) {
  pulseTab = tab;
  document.querySelectorAll('#pulse-tabs .sub-tab').forEach(t =>
    t.classList.toggle('active', t.dataset.tab === tab));
  document.querySelectorAll('.pulse-pane').forEach(p =>
    p.classList.toggle('active', p.id === 'pulse-' + tab));
  refreshPulse();
}

function refreshPulse() {
  if (pulseTab === 'overview') loadPulseOverview();
  if (pulseTab === 'markets') loadMarkets();
  if (pulseTab === 'resolve') loadResolveList();
  if (pulseTab === 'stakes') loadStakes();
  if (pulseTab === 'create') {
    const el = document.getElementById('c-closes');
    if (el && !el.value) {
      const d = new Date();
      d.setDate(d.getDate() + 1);
      d.setHours(23, 59, 0, 0);
      el.value = toLocalInput(d);
    }
  }
}

// ══════════════════════════════════════════════════════════
// SHIPPING (your existing logic)
// ══════════════════════════════════════════════════════════
async function loadShipping() {
  const content = document.getElementById('ship-content');
  content.innerHTML = '<div class="loading">Loading…</div>';
  try {
    const [pendingRes, shippedRes] = await Promise.all([
      sb.from('pickup_requests').select('*').eq('status', 'pending').order('requested_at', { ascending: true }),
      sb.from('orders').select('*').eq('status', 'shipped').order('shipped_at', { ascending: false }).limit(50),
    ]);
    if (pendingRes.error) {
      content.innerHTML = `<div class="empty"><div class="empty-icon">⚠️</div>${esc(pendingRes.error.message)}</div>`;
      return;
    }
    if (shippedRes.error) {
      content.innerHTML = `<div class="empty"><div class="empty-icon">⚠️</div>${esc(shippedRes.error.message)}</div>`;
      return;
    }
    pendingRequests = pendingRes.data || [];
    shippedOrders = shippedRes.data || [];
    document.getElementById('count-pending').textContent = pendingRequests.length;
    document.getElementById('count-shipped').textContent = shippedOrders.length;
    renderShipping();
  } catch (err) {
    content.innerHTML = `<div class="empty"><div class="empty-icon">⚠️</div>${esc(err.message)}</div>`;
  }
}

function renderShipping() {
  const content = document.getElementById('ship-content');
  if (shipTab === 'pending') {
    if (!pendingRequests.length) {
      content.innerHTML = `<div class="empty"><div class="empty-icon">📭</div>No pending pickup requests</div>`;
      return;
    }
    content.innerHTML = pendingRequests.map(req => `
      <div class="req-card">
        <div class="req-top">
          <div>
            <div class="req-item">${esc(req.item_title || 'Order')}</div>
            <div class="req-store">${esc(req.store_name || '')}</div>
          </div>
          <div class="req-value">₦${Number(req.item_value_ngn || 0).toLocaleString()}</div>
        </div>
        <div class="req-section">
          <div class="req-label">Pickup From</div>
          <div class="req-row"><b>${esc(req.pickup_name || '—')}</b><span>${esc(req.pickup_phone || '')}</span></div>
          <div class="req-row"><span>${esc(req.pickup_address || 'No address')} · ${esc(req.pickup_state || '')}</span></div>
        </div>
        <div class="req-section">
          <div class="req-label">Deliver To</div>
          <div class="req-row"><b>${esc(req.delivery_name || '—')}</b><span>${esc(req.delivery_phone || '')}</span></div>
          <div class="req-row"><span>${esc(req.delivery_address || 'No address')} · ${esc(req.delivery_state || '')}</span></div>
        </div>
        <div class="req-meta">
          <span>⚖️ ${req.weight_kg || '—'} kg</span>
          <span>🕐 ${timeAgo(req.requested_at)}</span>
        </div>
        ${req.note ? `<div class="req-section"><div class="req-label">Note</div><div class="req-row"><span>${esc(req.note)}</span></div></div>` : ''}
        <div class="req-actions">
          <button class="btn btn-primary" style="flex:1" onclick="openShipModal('${req.id}','${req.order_id}')">🚚 Mark Shipped</button>
        </div>
      </div>`).join('');
  } else {
    if (!shippedOrders.length) {
      content.innerHTML = `<div class="empty"><div class="empty-icon">📭</div>No shipped orders yet</div>`;
      return;
    }
    content.innerHTML = shippedOrders.map(order => `
      <div class="req-card">
        <div class="req-top">
          <div>
            <div class="req-item">${esc(order.title || 'Order')}</div>
            <div class="req-store">Courier: ${esc(order.courier || '—')}${order.tracking_number ? ' · ' + esc(order.tracking_number) : ''}</div>
          </div>
          <span class="status-pill status-shipped">Shipped</span>
        </div>
        <div class="req-meta"><span>🕐 Shipped ${timeAgo(order.shipped_at)}</span></div>
        <div class="req-actions">
          <button class="btn btn-green" style="flex:1" onclick="markDelivered('${order.id}')">✅ Mark Delivered</button>
        </div>
      </div>`).join('');
  }
}

function openShipModal(requestId, orderId) {
  activeRequestId = requestId;
  activeOrderId = orderId;
  document.getElementById('modal-courier').value = '';
  document.getElementById('modal-tracking').value = '';
  document.getElementById('ship-modal').classList.add('show');
}
function closeShipModal() {
  document.getElementById('ship-modal').classList.remove('show');
  activeRequestId = null;
  activeOrderId = null;
}

async function confirmMarkShipped() {
  const courier = document.getElementById('modal-courier').value.trim();
  const tracking = document.getElementById('modal-tracking').value.trim();
  if (!courier) { alert('Enter a courier name'); return; }

  const btn = document.getElementById('modal-confirm-ship');
  btn.disabled = true;
  btn.textContent = 'Saving…';

  const autoRelease = new Date();
  autoRelease.setDate(autoRelease.getDate() + 7);

  try {
    const orderUpdate = await sb.from('orders').update({
      status: 'shipped',
      courier,
      tracking_number: tracking || null,
      shipped_at: new Date().toISOString(),
      auto_release_at: autoRelease.toISOString(),
    }).eq('id', activeOrderId).select();

    if (orderUpdate.error) {
      alert('Failed: ' + orderUpdate.error.message);
      btn.disabled = false; btn.textContent = 'Confirm'; return;
    }
    if (!orderUpdate.data?.length) {
      alert('Order update affected 0 rows — likely RLS. Not marked shipped.');
      btn.disabled = false; btn.textContent = 'Confirm'; return;
    }

    await sb.from('pickup_requests').update({ status: 'fulfilled' }).eq('id', activeRequestId).select();

    const { data: order } = await sb.from('orders').select('buyer_id,title').eq('id', activeOrderId).single();
    if (order) {
      await sb.from('notifications').insert({
        user_id: order.buyer_id,
        type: 'order_shipped',
        comment_text: `"${order.title || 'Your order'}" has been shipped via ${courier}${tracking ? ` · Tracking: ${tracking}` : ''}. Confirm delivery when it arrives.`,
        created_at: new Date().toISOString(),
      });
    }

    btn.disabled = false; btn.textContent = 'Confirm';
    closeShipModal();
    loadShipping();
    toast('Marked shipped');
  } catch (err) {
    alert('Error: ' + (err.message || 'Unknown'));
    btn.disabled = false; btn.textContent = 'Confirm';
  }
}

async function markDelivered(orderId) {
  if (!confirm('Mark delivered? This releases escrow to the seller.')) return;
  try {
    const { data: order, error: orderErr } = await sb.from('orders').select('*').eq('id', orderId).single();
    if (orderErr || !order) { alert('Order not found'); return; }

    const escrowRes = await sb.rpc('escrow_release_points', { p_order_id: order.id });
    if (escrowRes.error) {
      alert('Escrow release FAILED: ' + escrowRes.error.message);
      return;
    }

    const delUpdate = await sb.from('orders').update({
      status: 'delivered',
      delivered_at: new Date().toISOString(),
      confirmed_at: new Date().toISOString(),
    }).eq('id', orderId).select();

    if (delUpdate.error) { alert('Escrow ok, but mark delivered failed: ' + delUpdate.error.message); return; }
    if (!delUpdate.data?.length) { alert('Escrow ok, but 0 rows updated (RLS?)'); return; }

    try {
      await sb.rpc('increment_storefront_stats', { p_seller_id: order.seller_id, p_revenue: order.price_ngn || 0 });
    } catch (e) { console.warn(e); }

    await sb.from('notifications').insert({
      user_id: order.seller_id,
      type: 'order_delivered',
      comment_text: `"${order.title || 'Your order'}" was delivered. Funds released to your wallet.`,
      created_at: new Date().toISOString(),
    });

    loadShipping();
    toast('Delivered · escrow released');
  } catch (err) {
    alert('Error: ' + (err.message || 'Unknown'));
  }
}

// ══════════════════════════════════════════════════════════
// PULSE
// ══════════════════════════════════════════════════════════
async function loadPulseOverview() {
  const statsEl = document.getElementById('pulse-stats');
  const needEl = document.getElementById('pulse-needs-resolve');
  const openEl = document.getElementById('pulse-open-list');
  const now = new Date().toISOString();

  const [openRes, closedRes, resolvedRes, stakesRes] = await Promise.all([
    sb.from('predictions').select('id', { count: 'exact', head: true }).eq('status', 'open').gt('closes_at', now),
    sb.from('predictions').select('id', { count: 'exact', head: true }).eq('status', 'open').lte('closes_at', now),
    sb.from('predictions').select('id', { count: 'exact', head: true }).eq('status', 'resolved'),
    sb.from('prediction_stakes').select('amount_mp, status'),
  ]);

  const stakes = stakesRes.data || [];
  const pendingVol = stakes.filter(s => s.status === 'pending').reduce((a, s) => a + Number(s.amount_mp || 0), 0);

  statsEl.innerHTML = `
    <div class="stat-card"><div class="stat-label">Open</div><div class="stat-value accent">${openRes.count ?? 0}</div></div>
    <div class="stat-card"><div class="stat-label">To resolve</div><div class="stat-value amber">${closedRes.count ?? 0}</div></div>
    <div class="stat-card"><div class="stat-label">Resolved</div><div class="stat-value green">${resolvedRes.count ?? 0}</div></div>
    <div class="stat-card"><div class="stat-label">Pending vol</div><div class="stat-value">${fmtMP(pendingVol)}</div></div>`;

  const { data: closed } = await sb.from('predictions')
    .select('id, title, category, total_pool, stake_count, closes_at, status')
    .eq('status', 'open').lte('closes_at', now)
    .order('closes_at', { ascending: false }).limit(10);
  needEl.innerHTML = renderMarketCards(closed || [], true);

  const { data: open } = await sb.from('predictions')
    .select('id, title, category, total_pool, stake_count, closes_at, status')
    .eq('status', 'open').gt('closes_at', now)
    .order('closes_at', { ascending: true }).limit(10);
  openEl.innerHTML = renderMarketCards(open || [], false);
}

function renderMarketCards(rows, showResolve) {
  if (!rows.length) return '<div class="muted-center">Nothing here</div>';
  return rows.map(p => {
    const canResolve = p.status !== 'resolved';
    const titleJs = String(p.title || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    return `
    <div class="market-card" id="mcard-${p.id}">
      <div class="market-title">${esc(p.title)}</div>
      <div class="market-meta">
        ${statusBadge(p)}
        <span>${esc(p.category || '')}</span>
        <span>${fmtMP(p.total_pool)}</span>
        <span>${p.stake_count || 0} stakers</span>
        <span>${fmtTime(p.closes_at)}</span>
      </div>
      <div class="market-actions">
        ${canResolve ? `<button class="btn btn-primary btn-sm" onclick="goResolve('${p.id}')">Resolve</button>` : ''}
        <button class="btn btn-danger btn-sm" onclick="deletePrediction('${p.id}', '${titleJs}', ${Number(p.total_pool)||0}, ${Number(p.stake_count)||0})">Delete</button>
      </div>
    </div>`;
  }).join('');
}

async function deletePrediction(id, title, pool, stakeCount) {
  const hasActivity = Number(pool) > 0 || Number(stakeCount) > 0;
  const msg = hasActivity
    ? `"${title}" already has stakes/pool.\n\nPending stakes will be refunded, then the market will be permanently deleted.\n\nContinue?`
    : `Delete "${title}"?\n\nThis cannot be undone.`;
  if (!confirm(msg)) return;

  try {
    if (hasActivity) {
      // Refund any pending stakes first
      const voidRes = await sb.rpc('void_prediction', {
        p_prediction_id: id,
        p_resolved_by: currentUser?.id || null,
      });
      if (voidRes.error && !String(voidRes.error.message || '').includes('Already resolved')) {
        // If not unresolved, try continue with deletes anyway for mistaken drafts
        console.warn('void_prediction:', voidRes.error);
      }
    }

    // Remove child rows then parent (order matters if no CASCADE)
    const s1 = await sb.from('prediction_stakes').delete().eq('prediction_id', id);
    if (s1.error) {
      toast('Could not delete stakes: ' + s1.error.message, 'error');
      return;
    }
    const s2 = await sb.from('prediction_options').delete().eq('prediction_id', id);
    if (s2.error) {
      toast('Could not delete options: ' + s2.error.message, 'error');
      return;
    }
    const s3 = await sb.from('predictions').delete().eq('id', id);
    if (s3.error) {
      toast('Could not delete market: ' + s3.error.message, 'error');
      return;
    }

    toast('Market deleted');
    document.getElementById('mcard-' + id)?.remove();
    if (currentSection === 'pulse') refreshPulse();
  } catch (err) {
    toast(err.message || 'Delete failed', 'error');
  }
}

function goResolve(id) {
  setPulseTab('resolve');
  setTimeout(() => {
    const sel = document.getElementById('r-pred');
    if (sel) { sel.value = id; onResolveChange(); }
  }, 50);
}

function setMarketFilter(f) {
  marketFilter = f;
  document.querySelectorAll('#pulse-markets .chip').forEach(c =>
    c.classList.toggle('active', c.dataset.f === f));
  loadMarkets();
}

async function loadMarkets() {
  const el = document.getElementById('pulse-markets-list');
  el.innerHTML = '<div class="loading">Loading…</div>';
  const now = new Date().toISOString();
  let q = sb.from('predictions')
    .select('id, title, category, total_pool, stake_count, closes_at, status, created_at')
    .order('created_at', { ascending: false }).limit(40);
  if (marketFilter === 'open') q = q.eq('status', 'open').gt('closes_at', now);
  else if (marketFilter === 'closed') q = q.eq('status', 'open').lte('closes_at', now);
  else if (marketFilter === 'resolved') q = q.eq('status', 'resolved');

  const { data, error } = await q;
  if (error) { el.innerHTML = `<div class="empty">${esc(error.message)}</div>`; return; }
  el.innerHTML = renderMarketCards(data || [], true);
}

// Create
function addOptRow() {
  const wrap = document.getElementById('c-options');
  const div = document.createElement('div');
  div.className = 'opt-row';
  div.innerHTML =
    '<input class="field c-opt" placeholder="Option" maxlength="80">' +
    '<input class="field c-prob" type="number" min="1" max="99" step="1" placeholder="%" value="0">';
  wrap.appendChild(div);
  const probs = [...wrap.querySelectorAll('.c-prob')];
  if (probs.length) {
    const even = Math.floor(100 / probs.length);
    let left = 100;
    probs.forEach((p, i) => {
      const v = i === probs.length - 1 ? left : even;
      p.value = v;
      left -= even;
    });
  }
  updateProbSum();
  wrap.querySelectorAll('.c-prob').forEach(el => {
    el.oninput = updateProbSum;
  });
}

function equalizeOpeningProbs() {
  const probs = [...document.querySelectorAll('#c-options .c-prob')];
  if (!probs.length) return;
  const even = Math.floor(100 / probs.length);
  let left = 100;
  probs.forEach((p, i) => {
    const v = i === probs.length - 1 ? left : even;
    p.value = v;
    left -= even;
  });
  updateProbSum();
}

function updateProbSum() {
  const el = document.getElementById('c-prob-sum');
  if (!el) return;
  const sum = [...document.querySelectorAll('#c-options .c-prob')]
    .reduce((s, i) => s + (parseFloat(i.value) || 0), 0);
  el.textContent = 'Sum: ' + sum + '%';
  el.style.color = Math.abs(sum - 100) < 0.5 ? 'var(--green)' : 'var(--red)';
}

document.addEventListener('input', (e) => {
  if (e.target && e.target.classList && e.target.classList.contains('c-prob')) updateProbSum();
});

async function createPrediction() {
  const title = document.getElementById('c-title').value.trim();
  const description = document.getElementById('c-desc').value.trim();
  const category = document.getElementById('c-category').value;
  const closesLocal = document.getElementById('c-closes').value;
  const errEl = document.getElementById('c-error');
  const btn = document.getElementById('c-submit');
  errEl.textContent = '';

  const rows = [...document.querySelectorAll('#c-options .opt-row')].map(row => ({
    label: (row.querySelector('.c-opt')?.value || '').trim(),
    pct: parseFloat(row.querySelector('.c-prob')?.value) || 0,
  })).filter(r => r.label);

  if (!title) { errEl.textContent = 'Title required'; return; }
  if (!closesLocal) { errEl.textContent = 'Close time required'; return; }
  if (rows.length < 2) { errEl.textContent = 'Need at least 2 options'; return; }
  const pctSum = rows.reduce((s, r) => s + r.pct, 0);
  if (Math.abs(pctSum - 100) > 0.5) {
    errEl.textContent = 'Opening % must total 100 (now ' + pctSum + '). Use Equalize or fix values.';
    return;
  }
  const closes_at = new Date(closesLocal).toISOString();
  if (new Date(closes_at) <= new Date()) { errEl.textContent = 'Close time must be in the future'; return; }

  btn.disabled = true; btn.textContent = 'Publishing…';

  const { data: pred, error } = await sb.from('predictions').insert({
    title, description: description || null, category, status: 'open', closes_at,
    total_pool: 0, prize_pool: 0, stake_count: 0, view_count: 0,
  }).select().single();

  if (error) {
    btn.disabled = false; btn.textContent = 'Publish market';
    errEl.textContent = error.message; return;
  }

  const { error: optErr } = await sb.from('prediction_options').insert(
    rows.map((r) => ({
      prediction_id: pred.id,
      label: r.label,
      total_staked: 0,
      opening_prob: Math.round((r.pct / 100) * 10000) / 10000, // 0–1
    }))
  );

  btn.disabled = false; btn.textContent = 'Publish market';
  if (optErr) {
    errEl.textContent = 'Options failed: ' + optErr.message +
      (String(optErr.message).includes('opening_prob')
        ? ' — Run the SQL to add opening_prob column first.'
        : '');
    return;
  }

  toast('Market published with opening odds');
  document.getElementById('c-title').value = '';
  document.getElementById('c-desc').value = '';
  const wrap = document.getElementById('c-options');
  wrap.innerHTML =
    '<div class="opt-row"><input class="field c-opt" placeholder="Option A" maxlength="80"><input class="field c-prob" type="number" min="1" max="99" step="1" placeholder="%" value="50"></div>' +
    '<div class="opt-row"><input class="field c-opt" placeholder="Option B" maxlength="80"><input class="field c-prob" type="number" min="1" max="99" step="1" placeholder="%" value="50"></div>';
  updateProbSum();
  setPulseTab('markets');
  setMarketFilter('open');
}

// Resolve
async function loadResolveList() {
  const sel = document.getElementById('r-pred');
  const prev = sel.value;
  const { data } = await sb.from('predictions')
    .select('id, title, status, closes_at, total_pool')
    .neq('status', 'resolved').order('closes_at', { ascending: true }).limit(80);

  sel.innerHTML = '<option value="">Select…</option>' + (data || []).map(p => {
    const tag = new Date(p.closes_at) <= new Date() ? 'CLOSED' : 'OPEN';
    return `<option value="${p.id}">[${tag}] ${esc(p.title)} — ${fmtMP(p.total_pool)}</option>`;
  }).join('');
  if (prev) sel.value = prev;

  const { data: recent } = await sb.from('predictions')
    .select('id, title, resolved_at, total_pool, resolved_option_id, prediction_options(id, label)')
    .eq('status', 'resolved').order('resolved_at', { ascending: false }).limit(8);

  const recentEl = document.getElementById('r-recent');
  if (!recent?.length) recentEl.innerHTML = '<div class="muted-center">No resolved markets yet</div>';
  else recentEl.innerHTML = recent.map(p => {
    const win = (p.prediction_options || []).find(o => o.id === p.resolved_option_id);
    return `<div class="market-card">
      <div class="market-title">${esc(p.title)}</div>
      <div class="market-meta">
        <span class="badge badge-resolved">Winner: ${esc(win?.label || '—')}</span>
        <span>${fmtMP(p.total_pool)}</span>
        <span>${fmtTime(p.resolved_at)}</span>
      </div>
    </div>`;
  }).join('');
}

async function onResolveChange() {
  const id = document.getElementById('r-pred').value;
  const detail = document.getElementById('r-detail');
  resolveSelectedOpt = null;
  document.getElementById('r-submit').disabled = true;
  document.getElementById('r-void').disabled = !id;
  document.getElementById('r-error').textContent = '';
  if (!id) { detail.classList.add('hidden'); return; }

  const { data: pred, error } = await sb.from('predictions')
    .select('*, prediction_options(*)').eq('id', id).single();
  if (error || !pred) { detail.classList.add('hidden'); toast(error?.message || 'Load failed', 'error'); return; }

  resolvePredCache = pred;
  const opts = (pred.prediction_options || []).sort((a, b) => (b.total_staked || 0) - (a.total_staked || 0));
  const prize = pred.prize_pool || (Number(pred.total_pool || 0) * 0.92);

  document.getElementById('r-meta').innerHTML = `
    <strong>${esc(pred.title)}</strong><br>
    ${statusBadge(pred)} · Pool <strong>${fmtMP(pred.total_pool)}</strong>
    · Prize <strong>${fmtMP(prize)}</strong>
    · ${pred.stake_count || 0} stakers · Closes ${fmtTime(pred.closes_at)}`;

  document.getElementById('r-options').innerHTML = opts.map(o => {
    const pct = pred.total_pool > 0 ? Math.round((o.total_staked / pred.total_pool) * 100) : 0;
    return `<label class="resolve-opt" id="ropt-${o.id}">
      <input type="radio" name="win-opt" value="${o.id}" onchange="selectWinOpt('${o.id}')">
      <span style="flex:1">${esc(o.label)}</span>
      <span style="font-size:12px;color:var(--text3)">${fmtMP(o.total_staked)} · ${pct}%</span>
    </label>`;
  }).join('');
  detail.classList.remove('hidden');
}

function selectWinOpt(optId) {
  resolveSelectedOpt = optId;
  document.querySelectorAll('.resolve-opt').forEach(el => el.classList.remove('selected'));
  document.getElementById('ropt-' + optId)?.classList.add('selected');
  document.getElementById('r-submit').disabled = false;
}

async function submitResolve() {
  const predId = document.getElementById('r-pred').value;
  if (!predId || !resolveSelectedOpt) return;
  const label = resolvePredCache?.prediction_options?.find(o => o.id === resolveSelectedOpt)?.label;
  if (!confirm(`Resolve?\n\nWinner: ${label}\n\nPays winners from prize pool. Hard to undo.`)) return;

  const btn = document.getElementById('r-submit');
  const errEl = document.getElementById('r-error');
  btn.disabled = true; errEl.textContent = '';

  const { data, error } = await sb.rpc('resolve_prediction', {
    p_prediction_id: predId,
    p_winning_option_id: resolveSelectedOpt,
    p_resolved_by: currentUser.id,
  });

  btn.disabled = false;
  if (error) { errEl.textContent = error.message; toast(error.message, 'error'); return; }
  if (!data?.ok) { errEl.textContent = data?.error || 'Failed'; toast(data?.error || 'Failed', 'error'); return; }

  if (data.mode === 'refund_all') toast(`Refunded ${data.refunded_count} · ${data.total_paid} MP`);
  else toast(`Settled · ${data.winners} won, ${data.losers} lost · paid ${data.total_paid} MP`);

  document.getElementById('r-detail').classList.add('hidden');
  loadResolveList();
}

async function submitVoid() {
  const predId = document.getElementById('r-pred').value;
  if (!predId) return;
  if (!confirm('Void and refund ALL pending stakes?')) return;
  const btn = document.getElementById('r-void');
  btn.disabled = true;
  const { data, error } = await sb.rpc('void_prediction', {
    p_prediction_id: predId,
    p_resolved_by: currentUser.id,
  });
  btn.disabled = false;
  if (error || !data?.ok) { toast(error?.message || data?.error || 'Void failed', 'error'); return; }
  toast(`Voided · refunded ${data.refunded} · ${data.total} MP`);
  document.getElementById('r-detail').classList.add('hidden');
  loadResolveList();
}

// Stakes
async function loadStakes() {
  const el = document.getElementById('stakes-list');
  el.innerHTML = '<div class="loading">Loading…</div>';
  const status = document.getElementById('stakes-status').value;
  let q = sb.from('prediction_stakes').select(`
    id, amount_mp, status, actual_return, created_at, user_id,
    prediction:predictions(title), option:prediction_options(label)
  `).order('created_at', { ascending: false }).limit(60);
  if (status) q = q.eq('status', status);

  const { data, error } = await q;
  if (error) { el.innerHTML = `<div class="empty">${esc(error.message)}</div>`; return; }
  if (!data?.length) { el.innerHTML = '<div class="empty">No stakes</div>'; return; }

  el.innerHTML = data.map(s => `
    <div class="stake-card">
      <div class="stake-row">
        <strong>${esc(s.prediction?.title || '—')}</strong>
        <span class="badge badge-${esc(s.status)}">${esc(s.status)}</span>
      </div>
      <div class="stake-row">
        <span>Pick: ${esc(s.option?.label || '—')}</span>
        <span>${fmtMP(s.amount_mp)} → ${fmtMP(s.actual_return)}</span>
      </div>
      <div class="stake-muted">${fmtTime(s.created_at)} · user ${esc(String(s.user_id).slice(0, 8))}…</div>
    </div>`).join('');
}


// ══════════════════════════════════════════════════════════
// VERIFY / KYC
// ══════════════════════════════════════════════════════════
let verifyTab = 'queue';
let verifyCache = { pending: [], paid: [], active: [] };

function setVerifyTab(tab) {
  verifyTab = tab;
  document.querySelectorAll('#verify-tabs .sub-tab').forEach(t =>
    t.classList.toggle('active', t.dataset.tab === tab));
  renderVerify();
}

async function loadVerify() {
  const content = document.getElementById('verify-content');
  if (!content) return;
  content.innerHTML = '<div class="loading">Loading…</div>';
  try {
    const [pendingRes, paidRes, activeRes] = await Promise.all([
      sb.from('kyc_submissions')
        .select('id, user_id, document_url, status, created_at, admin_legal_name')
        .eq('status', 'pending')
        .order('created_at', { ascending: true })
        .limit(80),
      sb.from('users')
        .select('id, username, avatar, legal_full_name, kyc_status, kyc_document_url, verification_mp_paid, verification_mp_paid_at, is_verified, verified_until')
        .eq('verification_mp_paid', true)
        .order('verification_mp_paid_at', { ascending: false })
        .limit(80),
      sb.from('users')
        .select('id, username, avatar, legal_full_name, is_verified, verified_until, verification_mp_paid, kyc_status')
        .eq('is_verified', true)
        .gt('verified_until', new Date().toISOString())
        .order('verified_until', { ascending: true })
        .limit(80),
    ]);

    if (pendingRes.error) throw pendingRes.error;
    if (paidRes.error) throw paidRes.error;
    if (activeRes.error) throw activeRes.error;

    const pending = pendingRes.data || [];
    // Enrich pending with usernames
    const uids = [...new Set(pending.map(p => p.user_id))];
    let userMap = {};
    if (uids.length) {
      const { data: users } = await sb.from('users')
        .select('id, username, avatar, verification_mp_paid, verification_mp_paid_at, kyc_status, legal_full_name, is_verified, verified_until')
        .in('id', uids);
      (users || []).forEach(u => { userMap[u.id] = u; });
    }
    verifyCache.pending = pending.map(p => ({ ...p, user: userMap[p.user_id] || null }));
    // Paid but badge not active (or expired)
    verifyCache.paid = (paidRes.data || []).filter(u => {
      const active = u.is_verified && u.verified_until && new Date(u.verified_until) > new Date();
      return !active;
    });
    verifyCache.active = activeRes.data || [];

    const c1 = document.getElementById('count-kyc-pending');
    const c2 = document.getElementById('count-verify-paid');
    if (c1) c1.textContent = verifyCache.pending.length;
    if (c2) c2.textContent = verifyCache.paid.length;

    renderVerify();
  } catch (err) {
    content.innerHTML = `<div class="empty"><div class="empty-icon">⚠️</div>${esc(err.message)}</div>`;
  }
}

function renderVerify() {
  const content = document.getElementById('verify-content');
  if (!content) return;

  if (verifyTab === 'search') {
    content.innerHTML = `
      <div class="card form-card">
        <div class="card-head">Find user</div>
        <input class="field" id="v-search" placeholder="Username (exact or partial)" onkeydown="if(event.key==='Enter')searchVerifyUser()">
        <button class="btn btn-primary btn-block" style="margin-top:10px" onclick="searchVerifyUser()">Search</button>
        <div id="v-search-results" style="margin-top:14px"></div>
      </div>`;
    return;
  }

  if (verifyTab === 'queue') {
    const rows = verifyCache.pending;
    if (!rows.length) {
      content.innerHTML = `<div class="empty"><div class="empty-icon">✓</div>No pending ID reviews</div>`;
      return;
    }
    content.innerHTML = rows.map(row => verifyKycCard(row)).join('');
    return;
  }

  if (verifyTab === 'paid') {
    const rows = verifyCache.paid;
    if (!rows.length) {
      content.innerHTML = `<div class="empty"><div class="empty-icon">💳</div>No users waiting with MP paid</div>`;
      return;
    }
    content.innerHTML = rows.map(u => verifyUserCard(u, { showActivate: true })).join('');
    return;
  }

  if (verifyTab === 'active') {
    const rows = verifyCache.active;
    if (!rows.length) {
      content.innerHTML = `<div class="empty"><div class="empty-icon">—</div>No active badges</div>`;
      return;
    }
    content.innerHTML = rows.map(u => verifyUserCard(u, { showRevoke: true })).join('');
  }
}

function paidPill(u) {
  if (u?.verification_mp_paid) {
    return `<span class="badge badge-won">1 MP paid</span>`;
  }
  return `<span class="badge badge-pending">MP not paid</span>`;
}

function verifyKycCard(row) {
  const u = row.user || {};
  const uname = u.username || row.user_id?.slice(0, 8) || '—';
  const doc = row.document_url || u.kyc_document_url || '';
  const paid = !!u.verification_mp_paid;
  return `
  <div class="req-card" id="kyc-${row.id}">
    <div class="req-top">
      <div>
        <div class="req-item">@${esc(uname)}</div>
        <div class="req-store">${timeAgo(row.created_at)} · KYC pending</div>
      </div>
      <div style="display:flex;flex-direction:column;gap:6px;align-items:flex-end">
        ${paidPill(u)}
        ${paid ? '<span class="badge badge-resolved">Ready to activate</span>' : '<span class="badge badge-closed">Awaiting 1 MP</span>'}
      </div>
    </div>
    <div class="req-section">
      <div class="req-label">ID document</div>
      ${doc
        ? `<a class="kyc-doc-link" href="${esc(doc)}" target="_blank" rel="noopener">Open document ↗</a>
           <div class="kyc-doc-preview"><img src="${esc(doc)}" alt="ID" onerror="this.parentElement.innerHTML='<span class=stake-muted>Preview unavailable — open link</span>'"></div>`
        : '<span class="stake-muted">No document URL</span>'}
    </div>
    <label class="label">Legal full name (from ID) *</label>
    <input class="field" id="legal-${row.user_id}" placeholder="Exactly as on the ID">
    <div class="req-actions" style="margin-top:10px;flex-wrap:wrap">
      <button class="btn btn-primary" style="flex:1;min-width:140px"
        onclick="approveKyc('${row.user_id}', ${paid ? 'true' : 'false'})">
        ${paid ? 'Approve + activate badge' : 'Approve KYC only'}
      </button>
      <button class="btn btn-danger" style="flex:1;min-width:100px"
        onclick="rejectKyc('${row.user_id}')">Reject</button>
      ${paid ? '' : `<button class="btn btn-ghost" style="flex:1;min-width:100px" onclick="activateBadgeOnly('${row.user_id}')">Activate badge only</button>`}
    </div>
  </div>`;
}

function verifyUserCard(u, opts = {}) {
  const until = u.verified_until ? fmtTime(u.verified_until) : '—';
  const active = u.is_verified && u.verified_until && new Date(u.verified_until) > new Date();
  return `
  <div class="req-card" id="vu-${u.id}">
    <div class="req-top">
      <div>
        <div class="req-item">@${esc(u.username || u.id?.slice(0,8))}</div>
        <div class="req-store">${esc(u.legal_full_name || 'No legal name yet')} · KYC ${esc(u.kyc_status || '—')}</div>
      </div>
      <div style="display:flex;flex-direction:column;gap:6px;align-items:flex-end">
        ${paidPill(u)}
        ${active ? '<span class="badge badge-resolved">Badge active</span>' : '<span class="badge badge-closed">Badge off</span>'}
      </div>
    </div>
    <div class="req-meta">
      <span>Until ${until}</span>
      ${u.verification_mp_paid_at ? `<span>Paid ${timeAgo(u.verification_mp_paid_at)}</span>` : ''}
    </div>
    ${u.kyc_document_url ? `<a class="kyc-doc-link" href="${esc(u.kyc_document_url)}" target="_blank" rel="noopener">View ID ↗</a>` : ''}
    <div class="req-actions" style="margin-top:10px">
      ${opts.showActivate ? `<button class="btn btn-primary" style="flex:1" onclick="activateBadgeOnly('${u.id}')">Activate 30 days</button>` : ''}
      ${opts.showRevoke ? `<button class="btn btn-danger" style="flex:1" onclick="revokeBadge('${u.id}')">Deactivate</button>` : ''}
      ${!opts.showActivate && !opts.showRevoke ? `
        <button class="btn btn-primary" style="flex:1" onclick="activateBadgeOnly('${u.id}')">Activate</button>
        <button class="btn btn-danger" style="flex:1" onclick="revokeBadge('${u.id}')">Deactivate</button>
      ` : ''}
    </div>
  </div>`;
}

async function approveKyc(userId, activate) {
  const input = document.getElementById('legal-' + userId);
  const name = (input?.value || '').trim();
  if (!name) { toast('Enter legal full name from the ID', 'error'); return; }
  if (!confirm(activate
    ? `Approve KYC for:\n${name}\n\nand activate verification badge for 30 days?`
    : `Approve KYC for:\n${name}\n\n(Badge not activated — user still needs 1 MP / manual activate)`)) return;

  try {
    const { data, error } = await sb.rpc('admin_approve_kyc', {
      p_user_id: userId,
      p_legal_full_name: name,
      p_activate_badge: !!activate,
      p_days: 30,
    });
    if (error) throw error;
    toast(activate ? 'KYC approved · badge active 30 days' : 'KYC approved');
    loadVerify();
  } catch (err) {
    toast(err.message || 'Approve failed', 'error');
  }
}

async function rejectKyc(userId) {
  const reason = prompt('Rejection reason (shown to user):', 'Document unclear — please resubmit');
  if (reason === null) return;
  try {
    const { error } = await sb.rpc('admin_reject_kyc', {
      p_user_id: userId,
      p_reason: reason || null,
    });
    if (error) throw error;
    toast('KYC rejected');
    loadVerify();
  } catch (err) {
    toast(err.message || 'Reject failed', 'error');
  }
}

async function activateBadgeOnly(userId) {
  if (!confirm('Activate verification badge for 30 days?')) return;
  try {
    const { error } = await sb.rpc('admin_grant_verification', {
      p_user_id: userId,
      p_days: 30,
    });
    if (error) throw error;
    toast('Badge activated · 30 days');
    loadVerify();
  } catch (err) {
    toast(err.message || 'Activate failed', 'error');
  }
}

async function revokeBadge(userId) {
  if (!confirm('Deactivate verification badge now?')) return;
  try {
    const { error } = await sb.rpc('admin_revoke_verification', { p_user_id: userId });
    if (error) throw error;
    toast('Badge deactivated');
    loadVerify();
  } catch (err) {
    toast(err.message || 'Revoke failed', 'error');
  }
}

async function searchVerifyUser() {
  const q = (document.getElementById('v-search')?.value || '').trim().replace(/^@/, '');
  const box = document.getElementById('v-search-results');
  if (!q) { box.innerHTML = ''; return; }
  box.innerHTML = '<div class="loading">Searching…</div>';
  const { data, error } = await sb.from('users')
    .select('id, username, avatar, legal_full_name, kyc_status, kyc_document_url, verification_mp_paid, verification_mp_paid_at, is_verified, verified_until')
    .ilike('username', '%' + q + '%')
    .limit(20);
  if (error) { box.innerHTML = `<div class="empty">${esc(error.message)}</div>`; return; }
  if (!data?.length) { box.innerHTML = '<div class="empty">No users</div>'; return; }
  box.innerHTML = data.map(u => verifyUserCard(u, {})).join('');
}


// ══════════════════════════════════════════════════════════
// ANALYTICS DASHBOARD
// ══════════════════════════════════════════════════════════
function anDays() {
  const el = document.getElementById('an-range');
  return parseInt(el && el.value ? el.value : '7', 10) || 7;
}
function anSinceISO(days) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - (days - 1));
  return d.toISOString();
}
function anTodayStartISO() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}
function fmtNum(n) {
  n = Number(n) || 0;
  if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'k';
  return n.toLocaleString('en-NG', { maximumFractionDigits: 2 });
}
function fmtMP(n) {
  return 'MP ' + (Number(n) || 0).toLocaleString('en-NG', { maximumFractionDigits: 2 });
}
async function anCount(table, filtersFn) {
  try {
    let q = sb.from(table).select('*', { count: 'exact', head: true });
    if (typeof filtersFn === 'function') q = filtersFn(q) || q;
    const { count, error } = await q;
    if (error) throw error;
    return count || 0;
  } catch (e) {
    console.warn('[an]', table, e.message || e);
    return null;
  }
}
async function anSumTx(types, sinceISO) {
  try {
    let q = sb.from('wallet_transactions')
      .select('*')
      .gte('created_at', sinceISO)
      .order('created_at', { ascending: false })
      .limit(5000);
    if (types && types.length) q = q.in('type', types);
    const { data, error } = await q;
    if (error) throw error;
    let sum = 0;
    (data || []).forEach(function(r) {
      const st = String(r.status || 'completed').toLowerCase();
      if (st === 'failed' || st === 'cancelled' || st === 'canceled' || st === 'rejected') return;
      const amt = Number(r.amount != null ? r.amount : (r.points != null ? r.points : r.value)) || 0;
      sum += Math.abs(amt);
    });
    return { sum: sum, rows: data || [] };
  } catch (e) {
    console.warn('[an] tx', e.message || e);
    return { sum: 0, rows: [] };
  }
}
function anBucketByDay(rows, days, amountKey) {
  const buckets = [];
  const labels = [];
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(now.getDate() - i);
    const key = d.toISOString().slice(0, 10);
    labels.push(days <= 7 ? d.toLocaleDateString('en-GB', { weekday: 'short' }) : d.getDate());
    buckets.push({ key: key, value: 0 });
  }
  const map = {};
  buckets.forEach(function(b) { map[b.key] = b; });
  (rows || []).forEach(function(r) {
    const k = String(r.created_at || '').slice(0, 10);
    if (map[k]) map[k].value += amountKey ? (Number(r[amountKey]) || 0) : 1;
  });
  return { labels: labels, values: buckets.map(function(b) { return b.value; }) };
}
function renderAnBars(el, series) {
  if (!el) return;
  const vals = series.values || [];
  const max = Math.max.apply(null, vals.concat([0.0001]));
  el.innerHTML =
    '<div class="an-bars">' +
      vals.map(function(v) {
        const h = Math.max(4, Math.round((v / max) * 88));
        return '<div class="an-bar" style="height:' + h + 'px" title="' + v + '"></div>';
      }).join('') +
    '</div>' +
    '<div class="an-bar-labels">' +
      '<span>' + (series.labels[0] || '') + '</span>' +
      '<span>' + (series.labels[series.labels.length - 1] || '') + '</span>' +
    '</div>';
}

async function loadAnalytics() {
  const days = anDays();
  const since = anSinceISO(days);
  const today = anTodayStartISO();
  const updated = document.getElementById('an-updated');
  if (updated) updated.textContent = 'Refreshing · last ' + days + ' day' + (days > 1 ? 's' : '');

  // Fast path: one RPC for core counts (seconds, not minutes)
  let usersTotal, usersPeriod, usersToday, verifiedActive, postsN, msgsPeriod, predsOpen, stakesPending;
  let platform = null;
  try {
    const { data, error } = await sb.rpc('admin_platform_stats', { p_days: days });
    if (error) throw error;
    platform = data;
  } catch (e) {
    console.warn('[an] platform_stats', e.message || e);
  }
  if (platform) {
    usersTotal = platform.users_total;
    usersPeriod = platform.users_period;
    usersToday = platform.users_today;
    verifiedActive = platform.verified_active;
    postsN = platform.posts_period;
    msgsPeriod = platform.messages_period;
    predsOpen = platform.preds_open;
    stakesPending = platform.stakes_pending;
  } else {
    const batch = await Promise.all([
      anCount('users'),
      anCount('users', function(q) { return q.gte('created_at', since); }),
      anCount('users', function(q) { return q.gte('created_at', today); }),
      anCount('users', function(q) { return q.eq('is_verified', true).gt('verified_until', new Date().toISOString()); }),
      anCount('posts', function(q) { return q.gte('created_at', since); }),
      anCount('messages', function(q) { return q.gte('created_at', since); }),
      anCount('predictions', function(q) { return q.eq('status', 'open'); }),
      anCount('prediction_stakes', function(q) { return q.eq('status', 'pending'); }),
    ]);
    usersTotal = batch[0]; usersPeriod = batch[1]; usersToday = batch[2]; verifiedActive = batch[3];
    postsN = batch[4]; msgsPeriod = batch[5]; predsOpen = batch[6]; stakesPending = batch[7];
  }

  // Wallet analytics via security-definer RPC (reads all txns despite RLS)
  let walletAn = null;
  try {
    const { data, error } = await sb.rpc('admin_wallet_analytics', { p_days: days });
    if (error) throw error;
    walletAn = data;
  } catch (e) {
    console.warn('[an] admin_wallet_analytics', e.message || e);
  }

  // Fallback client-side sum if RPC missing
  let giftTx = { sum: 0, rows: [] };
  let paidChatTx = { sum: 0, rows: [] };
  let verifyTx = { sum: 0, rows: [] };
  let buyTx = { sum: 0, rows: [] };
  if (walletAn) {
    giftTx = { sum: Number(walletAn.gift) || 0, rows: [] };
    paidChatTx = { sum: Number(walletAn.paid_chat) || 0, rows: [] };
    verifyTx = { sum: Number(walletAn.verification) || 0, rows: [] };
    buyTx = { sum: Number(walletAn.buy) || 0, rows: [] };
    // include other in total display
    giftTx.sumTotal = Number(walletAn.total_volume) || 0;
  } else {
    giftTx = await anSumTx(null, since); // all types
    paidChatTx = await anSumTx(['paid_chat', 'paid_chat_unlock'], since);
    verifyTx = await anSumTx(['verification'], since);
    buyTx = await anSumTx(['buy'], since);
    giftTx.sumTotal = giftTx.sum;
  }

  // User growth series
  let userRows = [];
  try {
    const { data } = await sb.from('users').select('created_at').gte('created_at', since).limit(5000);
    userRows = data || [];
  } catch (e) {}
  const userSeries = anBucketByDay(userRows, Math.min(days, 30), null);

  // Wallet series
  let moneySeries;
  if (walletAn && Array.isArray(walletAn.series)) {
    moneySeries = {
      labels: walletAn.series.map(function(s) {
        const d = new Date(s.date + 'T12:00:00Z');
        return days <= 7 ? d.toLocaleDateString('en-GB', { weekday: 'short' }) : d.getUTCDate();
      }),
      values: walletAn.series.map(function(s) { return Number(s.value) || 0; }),
    };
  } else {
    moneySeries = anBucketByDay(giftTx.rows || [], Math.min(days, 30), 'amount');
  }

  // Ops counts
  const kycPending = await anCount('users', function(q) { return q.eq('kyc_status', 'pending'); });
  let shipPending = null;
  try {
    // try common shipping tables
    shipPending = await anCount('shipping_requests', function(q) { return q.eq('status', 'pending'); });
    if (shipPending === null) shipPending = await anCount('orders', function(q) { return q.in('status', ['pending', 'paid', 'processing']); });
  } catch (e) {}

  // KPI grid
  const kpi = document.getElementById('an-kpi-grid');
  if (kpi) {
    const cards = [
      { label: 'Total users', value: usersTotal, delta: (usersToday != null ? ('+' + usersToday + ' today') : '—'), cls: 'up' },
      { label: 'New · ' + days + 'd', value: usersPeriod, delta: 'signups', cls: 'flat' },
      { label: 'Verified live', value: verifiedActive, delta: 'active badges', cls: 'up' },
      { label: 'Wallet volume', value: (giftTx.sumTotal != null ? giftTx.sumTotal : giftTx.sum), delta: (walletAn && walletAn.txn_count != null ? (walletAn.txn_count + ' txns') : (days + 'd movement')), cls: 'flat', money: true },
    ];
    kpi.innerHTML = cards.map(function(c) {
      const val = c.money ? fmtMP(c.value) : (c.value == null ? '—' : fmtNum(c.value));
      return (
        '<div class="an-kpi">' +
          '<div class="an-kpi-label">' + c.label + '</div>' +
          '<div class="an-kpi-value">' + val + '</div>' +
          '<div class="an-kpi-delta ' + c.cls + '">' + c.delta + '</div>' +
        '</div>'
      );
    }).join('');
  }

  renderAnBars(document.getElementById('an-chart-users'), userSeries);
  renderAnBars(document.getElementById('an-chart-wallet'), moneySeries);

  // Pulse health
  const pulseEl = document.getElementById('an-pulse-health');
  if (pulseEl) {
    let stakeVol = 0;
    try {
      const { data: stakes } = await sb.from('prediction_stakes')
        .select('amount, stake_amount, created_at, status')
        .gte('created_at', since)
        .limit(5000);
      (stakes || []).forEach(function(s) {
        stakeVol += Number(s.amount != null ? s.amount : s.stake_amount) || 0;
      });
    } catch (e) {}
    const rows = [
      ['Open markets', predsOpen],
      ['Pending stakes', stakesPending],
      ['Stake volume (' + days + 'd)', stakeVol != null ? fmtMP(stakeVol) : '—'],
    ];
    pulseEl.innerHTML = rows.map(function(r) {
      return '<div class="an-metric-row"><span class="an-metric-name">' + r[0] + '</span><span class="an-metric-val">' +
        (r[1] == null ? '—' : r[1]) + '</span></div>';
    }).join('');
  }

  // Engagement
  const eng = document.getElementById('an-engagement');
  if (eng) {
    const rows = [
      ['Posts published', postsN],
      ['Messages sent', msgsPeriod],
      ['Paid chat volume', fmtMP(paidChatTx.sum)],
    ];
    eng.innerHTML = rows.map(function(r) {
      return '<div class="an-metric-row"><span class="an-metric-name">' + r[0] + '</span><span class="an-metric-val">' +
        (r[1] == null ? '—' : (typeof r[1] === 'number' ? fmtNum(r[1]) : r[1])) + '</span></div>';
    }).join('');
  }

  // Money breakdown
  const moneyEl = document.getElementById('an-money');
  if (moneyEl) {
    const parts = [
      { name: 'Top-ups (buy)', val: buyTx.sum },
      { name: 'P2P gifts / transfers', val: giftTx.sum },
      { name: 'Verification fees', val: verifyTx.sum },
      { name: 'Paid chat + unlocks', val: paidChatTx.sum },
      { name: 'Other movement', val: walletAn ? (Number(walletAn.other) || 0) : 0 },
    ];
    const max = Math.max.apply(null, parts.map(function(p) { return p.val; }).concat([0.0001]));
    moneyEl.innerHTML = parts.map(function(p) {
      const pct = Math.round((p.val / max) * 100);
      return (
        '<div class="an-metric-row" style="flex-direction:column;align-items:stretch">' +
          '<div style="display:flex;justify-content:space-between;width:100%">' +
            '<span class="an-metric-name">' + p.name + '</span>' +
            '<span class="an-metric-val">' + fmtMP(p.val) + '</span>' +
          '</div>' +
          '<div class="an-metric-bar-track"><div class="an-metric-bar-fill" style="width:' + pct + '%"></div></div>' +
        '</div>'
      );
    }).join('');
  }

  // Ops
  const ops = document.getElementById('an-ops');
  if (ops) {
    ops.innerHTML =
      '<div class="an-ops-grid">' +
        '<div class="an-ops-tile warn"><div class="n">' + (kycPending == null ? '—' : kycPending) + '</div><div class="l">KYC pending</div></div>' +
        '<div class="an-ops-tile hot"><div class="n">' + (shipPending == null ? '—' : shipPending) + '</div><div class="l">Ship queue</div></div>' +
        '<div class="an-ops-tile ok"><div class="n">' + (predsOpen == null ? '—' : predsOpen) + '</div><div class="l">Live Pulse</div></div>' +
        '<div class="an-ops-tile"><div class="n">' + (stakesPending == null ? '—' : stakesPending) + '</div><div class="l">Open stakes</div></div>' +
      '</div>';
  }

  // Recent txns (RPC first — bypasses RLS)
  const txnEl = document.getElementById('an-txns');
  if (txnEl) {
    try {
      let txns = null;
      try {
        const { data, error } = await sb.rpc('admin_wallet_recent', { p_limit: 15 });
        if (!error) txns = data;
      } catch (e) {}
      if (!txns) {
        const { data } = await sb.from('wallet_transactions')
          .select('amount, points, type, note, created_at, status')
          .order('created_at', { ascending: false })
          .limit(12);
        txns = data;
      }
      if (!txns || !txns.length) {
        txnEl.innerHTML = '<div class="an-empty">No wallet activity yet' +
          (walletAn && walletAn.sample_types ? '<br><span style="font-size:11px">RPC types seen: ' + esc(JSON.stringify(walletAn.sample_types)) + '</span>' : '') +
          '</div>';
      } else {
        txnEl.innerHTML = (Array.isArray(txns) ? txns : []).map(function(t) {
          const typ = t.type || 'tx';
          const amt = Number(t.amount != null ? t.amount : t.points) || 0;
          const when = t.created_at ? new Date(t.created_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
          return (
            '<div class="an-txn">' +
              '<div class="an-txn-left">' +
                '<div class="an-txn-type">' + esc(typ) + '</div>' +
                '<div class="an-txn-meta">' + esc(when) + (t.note ? ' · ' + esc(String(t.note).slice(0, 40)) : '') + '</div>' +
              '</div>' +
              '<div class="an-txn-amt">' + fmtMP(amt) + '</div>' +
            '</div>'
          );
        }).join('');
      }
    } catch (e) {
      txnEl.innerHTML = '<div class="an-empty">Wallet feed unavailable</div>';
    }
  }

  if (updated) {
    updated.textContent = 'Updated ' + new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) +
      ' · range ' + days + 'd';
  }
}


// ══════════════════════════════════════════════════════════
// MODERATION (reports · users · audit)
// ══════════════════════════════════════════════════════════
let modTab = 'reports';

function setModTab(tab) {
  modTab = tab;
  document.querySelectorAll('#mod-tabs .sub-tab').forEach(function(b) {
    b.classList.toggle('active', b.dataset.tab === tab);
  });
  document.querySelectorAll('.mod-pane').forEach(function(p) {
    p.classList.toggle('active', p.id === 'mod-' + tab);
  });
  if (tab === 'reports') loadModReports();
  if (tab === 'log') loadModLog();
}

function loadModeration() {
  setModTab(modTab || 'reports');
  loadModReports();
}

async function loadModReports() {
  const list = document.getElementById('mod-reports-list');
  const statusEl = document.getElementById('mod-report-status');
  const status = statusEl ? statusEl.value : 'open';
  if (list) list.innerHTML = '<div class="loading">Loading reports…</div>';
  try {
    const { data, error } = await sb.rpc('admin_list_reports', {
      p_status: status || null,
      p_limit: 50,
    });
    if (error) throw error;
    const rows = data || [];
    if (status === 'open' || !status) {
      const openCount = rows.filter(function(r) { return r.status === 'open'; }).length;
      const el = document.getElementById('count-reports-open');
      if (el) el.textContent = String(status === 'open' ? rows.length : openCount);
    }
    if (!rows.length) {
      list.innerHTML = '<div class="an-empty">No reports in this queue</div>';
      return;
    }
    list.innerHTML = rows.map(function(r) {
      const when = r.created_at ? new Date(r.created_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
      const who = r.reported_username ? '@' + r.reported_username : (r.reported_user_id || '—');
      const by = r.reporter_username ? '@' + r.reporter_username : 'someone';
      return (
        '<div class="mod-card">' +
          '<div class="mod-card-top">' +
            '<div>' +
              '<div class="mod-title">' + esc(r.target_type || 'report') + ' · ' + esc(who) + '</div>' +
              '<div class="mod-meta">By ' + esc(by) + ' · ' + esc(when) +
                (r.reason ? '<br>Reason: ' + esc(r.reason) : '') +
                (r.details ? '<br>' + esc(String(r.details).slice(0, 160)) : '') +
                (r.target_id ? '<br>ID: ' + esc(String(r.target_id).slice(0, 8)) + '…' : '') +
              '</div>' +
            '</div>' +
            '<span class="mod-badge ' + esc(r.status || '') + '">' + esc(r.status || '') + '</span>' +
          '</div>' +
          (r.status === 'open' || r.status === 'reviewing' ? (
            '<input class="field mod-reason" id="note-' + r.id + '" placeholder="Admin note (optional)">' +
            '<div class="mod-actions">' +
              '<button class="btn btn-ghost" onclick="modResolve(\'' + r.id + '\',\'dismissed\',null)">Dismiss</button>' +
              '<button class="btn btn-ghost" onclick="modResolve(\'' + r.id + '\',\'actioned\',\'hide_post\')">Hide post</button>' +
              '<button class="btn btn-danger" onclick="modResolve(\'' + r.id + '\',\'actioned\',\'delete_post\')">Delete post</button>' +
              '<button class="btn btn-ghost" onclick="modResolve(\'' + r.id + '\',\'actioned\',\'warn\')">Warn user</button>' +
              '<button class="btn btn-danger" onclick="modResolve(\'' + r.id + '\',\'actioned\',\'suspend_7\')">Suspend 7d</button>' +
            '</div>'
          ) : (r.admin_note ? '<div class="mod-meta">Note: ' + esc(r.admin_note) + '</div>' : '')) +
        '</div>'
      );
    }).join('');
  } catch (e) {
    list.innerHTML = '<div class="an-empty">Reports unavailable — run admin_moderation.sql<br>' + esc(e.message || e) + '</div>';
  }
}

async function modResolve(id, status, also) {
  const noteEl = document.getElementById('note-' + id);
  const note = noteEl ? noteEl.value.trim() : '';
  try {
    const { error } = await sb.rpc('admin_resolve_report', {
      p_report_id: id,
      p_status: status,
      p_admin_note: note || null,
      p_also_action: also,
    });
    if (error) throw error;
    toast('Report updated');
    loadModReports();
  } catch (e) {
    toast(e.message || 'Failed', 'error');
  }
}

async function searchModUsers() {
  const q = (document.getElementById('mod-user-q') || {}).value || '';
  const list = document.getElementById('mod-users-list');
  list.innerHTML = '<div class="loading">Searching…</div>';
  try {
    const { data, error } = await sb.rpc('admin_search_users', { p_query: q, p_limit: 30 });
    if (error) throw error;
    const rows = data || [];
    if (!rows.length) {
      list.innerHTML = '<div class="an-empty">No users found</div>';
      return;
    }
    list.innerHTML = rows.map(function(u) {
      const chips = [];
      if (u.is_suspended) chips.push('<span class="mod-chip danger">Suspended</span>');
      if (u.is_deactivated) chips.push('<span class="mod-chip danger">Deactivated</span>');
      if (u.is_flagged) chips.push('<span class="mod-chip warn">Flagged</span>');
      if (u.warn_count) chips.push('<span class="mod-chip warn">Warns ' + u.warn_count + '</span>');
      if (u.is_verified) chips.push('<span class="mod-chip">Verified</span>');
      const av = u.avatar || '';
      return (
        '<div class="mod-card" id="user-card-' + u.id + '">' +
          '<div class="mod-user-row">' +
            '<img class="mod-user-av" src="' + esc(av) + '" onerror="this.style.opacity=0.3">' +
            '<div style="min-width:0;flex:1">' +
              '<div class="mod-title">@' + esc(u.username || 'user') + '</div>' +
              '<div class="mod-meta">' + esc(String(u.id).slice(0, 8)) + '…' +
                (u.suspension_reason ? '<br>' + esc(u.suspension_reason) : '') +
              '</div>' +
              '<div class="mod-user-flags">' + chips.join('') + '</div>' +
            '</div>' +
          '</div>' +
          '<input class="field mod-reason" id="ureason-' + u.id + '" placeholder="Reason (required for most actions)">' +
          '<div class="mod-actions">' +
            '<button class="btn btn-ghost" onclick="modUserAct(\'warn\',\'' + u.id + '\')">Warn</button>' +
            '<button class="btn btn-ghost" onclick="modUserAct(\'flag\',\'' + u.id + '\')">Flag</button>' +
            '<button class="btn btn-ghost" onclick="modUserAct(\'suspend1\',\'' + u.id + '\')">Suspend 1d</button>' +
            '<button class="btn btn-ghost" onclick="modUserAct(\'suspend7\',\'' + u.id + '\')">Suspend 7d</button>' +
            '<button class="btn btn-danger" onclick="modUserAct(\'suspend0\',\'' + u.id + '\')">Suspend permanent</button>' +
            '<button class="btn btn-ghost" onclick="modUserAct(\'unsuspend\',\'' + u.id + '\')">Unsuspend</button>' +
            '<button class="btn btn-danger" onclick="modUserAct(\'deactivate\',\'' + u.id + '\')">Deactivate</button>' +
            '<button class="btn btn-primary" onclick="modUserAct(\'reactivate\',\'' + u.id + '\')">Reactivate</button>' +
          '</div>' +
        '</div>'
      );
    }).join('');
  } catch (e) {
    list.innerHTML = '<div class="an-empty">' + esc(e.message || e) + '</div>';
  }
}

async function modUserAct(act, userId) {
  const reasonEl = document.getElementById('ureason-' + userId);
  const reason = reasonEl ? reasonEl.value.trim() : '';
  try {
    let error = null;
    if (act === 'warn') {
      if (!reason) return toast('Add a warning message', 'error');
      ({ error } = await sb.rpc('admin_warn_user', { p_user_id: userId, p_message: reason }));
    } else if (act === 'flag') {
      ({ error } = await sb.rpc('admin_flag_user', { p_user_id: userId, p_reason: reason || 'Flagged', p_flagged: true }));
    } else if (act === 'suspend1') {
      ({ error } = await sb.rpc('admin_suspend_user', { p_user_id: userId, p_days: 1, p_reason: reason || 'Suspended 1 day' }));
    } else if (act === 'suspend7') {
      ({ error } = await sb.rpc('admin_suspend_user', { p_user_id: userId, p_days: 7, p_reason: reason || 'Suspended 7 days' }));
    } else if (act === 'suspend0') {
      ({ error } = await sb.rpc('admin_suspend_user', { p_user_id: userId, p_days: 0, p_reason: reason || 'Permanent suspension' }));
    } else if (act === 'unsuspend') {
      ({ error } = await sb.rpc('admin_unsuspend_user', { p_user_id: userId, p_reason: reason || 'Unsuspended' }));
    } else if (act === 'deactivate') {
      ({ error } = await sb.rpc('admin_deactivate_user', { p_user_id: userId, p_reason: reason || 'Deactivated' }));
    } else if (act === 'reactivate') {
      ({ error } = await sb.rpc('admin_reactivate_user', { p_user_id: userId, p_reason: reason || 'Reactivated' }));
    }
    if (error) throw error;
    toast('Action applied');
    searchModUsers();
  } catch (e) {
    toast(e.message || 'Failed', 'error');
  }
}

async function loadModLog() {
  const list = document.getElementById('mod-log-list');
  list.innerHTML = '<div class="loading">Loading…</div>';
  try {
    const { data, error } = await sb.rpc('admin_moderation_log', { p_limit: 50 });
    if (error) throw error;
    const rows = data || [];
    if (!rows.length) {
      list.innerHTML = '<div class="an-empty">No moderation actions yet</div>';
      return;
    }
    list.innerHTML = rows.map(function(m) {
      const when = m.created_at ? new Date(m.created_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
      return (
        '<div class="an-txn">' +
          '<div class="an-txn-left">' +
            '<div class="an-txn-type">' + esc(m.action) + ' · ' + esc(m.target_type) + '</div>' +
            '<div class="an-txn-meta">' + esc(when) +
              (m.admin_username ? ' · @' + esc(m.admin_username) : '') +
              (m.reason ? ' · ' + esc(String(m.reason).slice(0, 60)) : '') +
            '</div>' +
          '</div>' +
        '</div>'
      );
    }).join('');
  } catch (e) {
    list.innerHTML = '<div class="an-empty">' + esc(e.message || e) + '</div>';
  }
}

