'use strict';

const $ = (id) => document.getElementById(id);
const STORE_KEY = 'transalpin-vtp-v2';
const OLD_STORE_KEY = 'transalpin-vtp-v1';

// Text inputs whose element id equals the container property.
const FIELDS = ['name', 'club', 'dstLocation', 'dstHabitat', 'dstAssembly', 'srcAddr', 'weight',
  'dimL', 'dimW', 'dimH', 'cName', 'cDect', 'cMatrix', 'cPhone', 'notes'];
// Carried over into a new container; everything else starts empty.
const SHARED_FIELDS = ['club', 'dstLocation', 'dstHabitat', 'dstAssembly', 'srcAddr', 'cName', 'cDect', 'cMatrix', 'cPhone'];
const DEFAULTS = { dstLocation: 'Messe Hamburg', dstHabitat: 'Transalpin' };
// The aggregation point is a fixed choice; anything else counts as not chosen yet.
const knownPoint = (v) => (CONFIG.aggregationPoints.includes(v) ? v : '');

// Length limits of the form, also enforced on import.
const MAXLEN = { name: 40, club: 40, dstLocation: 40, dstHabitat: 40, dstAssembly: 40, srcAddr: 60,
  weight: 8, dimL: 4, dimW: 4, dimH: 4, cName: 40, cDect: 12, cMatrix: 60, cPhone: 24, notes: 180 };

const QOS = {
  EF: ['Expedited Forwarding', 'must arrive'],
  AF: ['Assured Forwarding', 'should arrive'],
  BE: ['Best Effort', 'nice to have'],
};

/* ---------- small helpers ---------- */

// h('div.cls', 'text' | node | [nodes]...) -> element. Text is never parsed as HTML.
function h(spec, ...children) {
  const [tag, ...classes] = spec.split('.');
  const el = document.createElement(tag || 'div');
  if (classes.length) el.className = classes.join(' ');
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c.nodeType ? c : String(c));
  }
  return el;
}

// Small line icons, drawn in the text colour of their button.
const ICONS = {
  download: 'M12 4v11M7 11l5 5 5-5M5 20h14',
  trash: 'M4 7h16M10 4h4M6 7l1 13h10l1-13M10 11v5M14 11v5',
  x: 'M6 6l12 12M18 6L6 18',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  sun: 'M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8zM12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22'
    + 'M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8',
  moon: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z',
};

function svgIcon(name) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'ico');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}

function crc32(str) {
  let crc = ~0;
  for (const byte of new TextEncoder().encode(str)) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (0xEDB88320 & -(crc & 1));
  }
  return (~crc >>> 0).toString(16).toUpperCase().padStart(8, '0');
}

const round2 = (n) => Math.round(n * 100) / 100;
// 80 -> "80", 12.5 -> "12.50"
const money = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

/* ---------- state: all containers of this browser ---------- */

let state = { currentId: '', email: '', club: '', containers: [] };

// Container ID: six characters without look-alikes (no 0/O, 1/I). It is given
// once and stays with the container through edits, export and import, so the
// collected mails can be deduplicated: the last sheet per ID wins.
const ID_CHARS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const ID_RE = /^[2-9A-HJ-NP-Z]{6}$/;

function newId() {
  for (;;) {
    const rnd = crypto.getRandomValues(new Uint8Array(6));
    const id = [...rnd].map((b) => ID_CHARS[b % 32]).join('');
    if (!state.containers.some((c) => c.id === id)) return id;
  }
}

function newContainer(from) {
  const c = {
    id: newId(),
    qos: '', flags: [], packed: false,
    items: [{ qty: '1', desc: '', value: '' }],
    printed: '', mailed: '', // FCS of the sheet at the time it was marked, '' = not done
    cancelled: '', // time of the withdrawal, '' = not withdrawn
    everMailed: false, // stays true once marked as mailed: such a container is on the collected list
  };
  for (const f of FIELDS) c[f] = '';
  Object.assign(c, DEFAULTS);
  if (from) for (const f of SHARED_FIELDS) c[f] = from[f];
  if (state.club) {
    c.club = state.club;
    // Most clubs are their own assembly.
    if (!c.dstAssembly && CONFIG.assemblies.includes(state.club)) c.dstAssembly = state.club;
  }
  return c;
}

const current = () => state.containers.find((c) => c.id === state.currentId) || state.containers[0];

function save() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch { /* private mode: no persistence */ }
}

function load() {
  let s = null;
  try { s = JSON.parse(localStorage.getItem(STORE_KEY)); } catch { /* ignore broken data */ }
  if (s && Array.isArray(s.containers) && s.containers.length) {
    state = { currentId: '', email: s.email || '', club: '', containers: [] };
    for (const saved of s.containers) {
      const c = Object.assign(newContainer(), saved);
      if (!Array.isArray(c.items) || !c.items.length) c.items = [{ qty: '1', desc: '', value: '' }];
      if (!Array.isArray(c.flags)) c.flags = [];
      c.srcAddr = knownPoint(c.srcAddr);
      c.everMailed = !!(c.everMailed || c.mailed || c.cancelled);
      // Containers from before VTP/2.1 had a long internal ID: give them a proper one.
      if (!ID_RE.test(c.id) || state.containers.some((x) => x.id === c.id)) c.id = newId();
      if (saved.id === s.currentId) state.currentId = c.id;
      state.containers.push(c);
    }
    state.club = typeof s.club === 'string' ? s.club : '';
    if (!state.club) {
      // Before VTP/2.1 there was no club. If all containers go to the same
      // assembly and that is a known club, take it over; otherwise the page asks.
      const names = [...new Set(state.containers.map((c) => String(c.dstAssembly || '').trim()).filter(Boolean))];
      if (names.length === 1 && CONFIG.clubs.includes(names[0])) setClub(names[0]);
      // Their checksum changes with the new ID anyway, so locked ones get the club too.
      for (const c of state.containers) if (!String(c.club || '').trim()) c.club = state.club;
    }
  } else {
    const c = newContainer();
    // Take over the single form of the first version of this page.
    let old = null;
    try { old = JSON.parse(localStorage.getItem(OLD_STORE_KEY)); } catch { /* ignore */ }
    if (old) {
      for (const f of FIELDS) if (typeof old[f] === 'string' && old[f] !== '') c[f] = old[f];
      c.srcAddr = knownPoint(c.srcAddr);
      if (QOS[old.qos]) c.qos = old.qos;
      if (Array.isArray(old.flags)) c.flags = old.flags;
      if (old.payload) { c.name = old.payload; c.items = [{ qty: '1', desc: old.payload, value: old.value || '' }]; }
      state.email = old.email || '';
    }
    state.containers = [c];
  }
  if (!state.containers.some((c) => c.id === state.currentId)) state.currentId = state.containers[0].id;
}

// What gets printed, mailed and encoded for one container.
function sheetData(c) {
  const t = (f) => String(c[f] || '').trim();
  const items = c.items
    .map((i) => [parseInt(i.qty, 10) || 0, String(i.desc || '').trim(), parseFloat(i.value) || 0])
    .filter((i) => i[1]);
  const d = {
    id: c.id,
    name: t('name'),
    club: t('club'),
    dstLocation: t('dstLocation'), dstHabitat: t('dstHabitat'), dstAssembly: t('dstAssembly'),
    srcAddr: t('srcAddr'),
    weight: t('weight'), dimL: t('dimL'), dimW: t('dimW'), dimH: t('dimH'),
    qos: c.qos,
    cName: t('cName'), cDect: t('cDect'), cMatrix: t('cMatrix'), cPhone: t('cPhone'),
    flags: c.flags, notes: t('notes'),
    items, // [quantity, description, CHF per piece]
    value: round2(items.reduce((sum, i) => sum + i[0] * i[2], 0)),
  };
  // Frame check sequence: identifies this sheet, ties the label to the backup mail.
  d.fcs = '0x' + crc32(JSON.stringify(d));
  return d;
}

const pieces = (d) => d.items.reduce((sum, i) => sum + i[0], 0);

/* ---------- form <-> current container ---------- */

function itemRow(item) {
  const input = (cls, type, value, attrs) => {
    const el = h('input.' + cls);
    el.type = type;
    el.value = value;
    el.required = true;
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    return el;
  };
  const del = h('button.plain.icon', svgIcon('x'));
  del.type = 'button';
  del.title = 'Remove this line';
  del.setAttribute('aria-label', 'Remove this line');
  del.dataset.action = 'remove-item';
  return h('div.item-row',
    input('i-qty', 'number', item.qty, { min: '1', max: '9999', step: '1', inputmode: 'numeric', placeholder: 'Qty', 'aria-label': 'Quantity' }),
    input('i-desc', 'text', item.desc, { maxlength: '80', placeholder: 'e.g. Yealink T46G', 'aria-label': 'Description' }),
    input('i-value', 'number', item.value, { min: '0', step: 'any', inputmode: 'decimal', placeholder: 'CHF', 'aria-label': 'Value per piece in CHF' }),
    h('span.i-total'),
    del);
}

function renderItems(c) {
  $('items').replaceChildren(...c.items.map(itemRow));
}

function containerToForm(c) {
  $('cid').textContent = c.id;
  for (const f of FIELDS) $(f).value = c[f];
  for (const r of document.querySelectorAll('input[name=qos]')) r.checked = r.value === c.qos;
  for (const cb of document.querySelectorAll('input[name=flag]')) cb.checked = c.flags.includes(cb.value);
  $('packed').checked = !!c.packed;
  $('email').value = state.email;
  renderItems(c);
}

function formToContainer(c) {
  for (const f of FIELDS) c[f] = $(f).value;
  c.qos = document.querySelector('input[name=qos]:checked')?.value || '';
  c.flags = [...document.querySelectorAll('input[name=flag]:checked')].map((cb) => cb.value);
  c.packed = $('packed').checked;
  c.items = [...document.querySelectorAll('#items .item-row')].map((row) => ({
    qty: row.querySelector('.i-qty').value,
    desc: row.querySelector('.i-desc').value,
    value: row.querySelector('.i-value').value,
  }));
  state.email = $('email').value;
}

/* ---------- sidebar ---------- */

// 'off' | 'on' | 'stale' (marked, but the container was changed afterwards)
const statusOf = (mark, fcs) => (!mark ? 'off' : mark === fcs ? 'on' : 'stale');

function statusChip(c, d, key, word) {
  const st = statusOf(c[key], d.fcs);
  const chip = h('button.plain.chip.' + st,
    st === 'on' ? [svgIcon('check'), word] : st === 'stale' ? '! ' + word + ', then changed' : 'not ' + word);
  chip.type = 'button';
  chip.dataset.action = 'toggle-' + key;
  chip.dataset.id = c.id;
  chip.setAttribute('aria-pressed', String(st !== 'off'));
  chip.title = st === 'off' ? `Mark as ${word}` : `Mark as not ${word}`;
  return chip;
}

function renderSidebar() {
  $('clubName').textContent = state.club || '-';
  $('containers').replaceChildren(...state.containers.map((c) => {
    const d = sheetData(c);
    const select = h('button.plain.cont-select',
      h('span.cont-name', d.name || 'Unnamed container'),
      h('span.cont-sub.cont-id', 'ID ' + c.id),
      h('span.cont-sub', d.items.length
        ? `${d.items.length} ${d.items.length === 1 ? 'line' : 'lines'}, ${pieces(d)} pcs - CHF ${money(d.value)}`
        : 'no items yet'));
    select.type = 'button';
    select.dataset.action = 'select';
    select.dataset.id = c.id;
    const label = d.name || 'Unnamed container';
    const icon = (action, name, title, aria) => {
      const b = h('button.plain.icon', svgIcon(name));
      b.type = 'button';
      b.title = title;
      b.setAttribute('aria-label', aria);
      b.dataset.action = action;
      b.dataset.id = c.id;
      return b;
    };
    const exp = icon('export', 'download', 'Export this container as a file', `Export container ${label}`);
    // Once mailed, a container is on the collected list: it has to be withdrawn before it can be deleted.
    const del = icon('delete', 'trash',
      canDelete(c) ? 'Delete this container' : 'Mailed before: withdraw it first (step 4)', `Delete container ${label}`);
    if (!canDelete(c)) del.classList.add('blocked');
    const li = h('li.cont', select,
      h('div.cont-status',
        c.cancelled ? h('span.chip.cancelled', 'cancelled') : null,
        statusChip(c, d, 'printed', 'printed'), statusChip(c, d, 'mailed', 'mailed'),
        h('span.cont-tools', exp, del)));
    if (c.cancelled) li.classList.add('cancelled');
    if (c.id === state.currentId) { li.classList.add('current'); select.setAttribute('aria-current', 'true'); }
    return li;
  }));
}

/* ---------- label ---------- */

function field(cls, key, desc, value) {
  return h('div.f.' + cls, h('div.kd', h('div.k', key), h('div.d', desc)), h('div.v', value));
}

function ruler() {
  const tens = h('div.bits');
  const ones = h('div.bits');
  for (let i = 0; i < 32; i++) {
    tens.append(h('span', i % 10 === 0 ? i / 10 : ' '));
    ones.append(h('span', i % 10));
  }
  return h('div.ruler', tens, ones);
}

// The one-line machine-readable copy of a sheet: used in the mail and in the QR code.
function machineLine(d) {
  return 'VTP2.1 ' + JSON.stringify(d);
}

// Same line in pure ASCII: every other character becomes a JSON \uXXXX escape.
// Many QR scanners garble raw UTF-8 (umlauts vanish); JSON parsers turn the
// escapes back into the original characters, so nothing is lost.
function asciiJson(json) {
  return json.replace(/[^\x20-\x7e]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
}

// QR code of `text` as an inline SVG element; null if the text does not fit at this error correction level.
function qrSvg(text, level) {
  if (typeof qrcode !== 'function') return null;
  let qr;
  try {
    qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];
    qr = qrcode(0, level); // version: auto
    qr.addData(text, 'Byte');
    qr.make();
  } catch { return null; }
  const n = qr.getModuleCount();
  const quiet = 4;
  let path = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) if (qr.isDark(r, c)) path += `M${c} ${r}h1v1h-1z`;
  }
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `${-quiet} ${-quiet} ${n + 2 * quiet} ${n + 2 * quiet}`);
  svg.setAttribute('shape-rendering', 'crispEdges');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'QR code with the data of this transport sheet');
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', path);
  p.setAttribute('fill', '#000');
  svg.append(p);
  return svg;
}

// QR code for a sheet. It never contains the item list: long lists make the
// code too dense to scan from a label. The list lives in the mailed sheet and
// is matched to the label by the FCS, which is computed over the full data.
function sheetQr(d) {
  const { items, ...rest } = d;
  const text = asciiJson(machineLine({ ...rest, itemCount: items.length }));
  return qrSvg(text, 'M') || qrSvg(text, 'L');
}

function sheetHead(boxTitle, boxSub) {
  const logo = h('img');
  logo.src = 'transalpin-bahnhofsschild-primitive.svg';
  logo.alt = 'Transalpin';
  return h('div.head',
    logo,
    h('div.title', h('div.t1', 'VAN-Transport-Protocol'),
      h('div.t2', `VTP/2.1 - ${CONFIG.event} - one frame = one properly packaged container`)),
    h('div.dir', h('div.t1', boxTitle), h('div.t2', boxSub)));
}

const dash = (s) => s || '-';
const dimsText = (d) => (d.dimL || d.dimW || d.dimH
  ? `${dash(d.dimL)} × ${dash(d.dimW)} × ${dash(d.dimH)} cm` : '-');

function buildLabel(d, dir, qr) {
  const out = dir === 'out';

  const eventAddr = [
    h('div.line', dash(d.dstLocation)),
    h('div.line', 'Habitat: ' + dash(d.dstHabitat)),
    h('div.line.big', 'Assembly: ' + dash(d.dstAssembly)),
  ];
  const homeAddr = [h('div.line.big', dash(d.srcAddr))];

  const contact = [['Club', d.club], ['Name', d.cName], ['DECT', d.cDect], ['Matrix', d.cMatrix], ['Phone', d.cPhone]]
    .filter(([, val]) => val)
    .map(([k, val]) => h('div.line', h('span.ck', k + ':'), val));

  const dimsField = field('top', 'Frame Size:', 'L × W × H in cm', dimsText(d));
  dimsField.querySelector('.v').classList.add('dims');

  const payload = [
    h('div.line.pname', dash(d.name)),
    d.items.length ? h('div.line.psum',
      `${d.items.length} ${d.items.length === 1 ? 'line' : 'lines'}, ${pieces(d)} pcs - see payload list`) : null,
  ];

  const options = [
    d.flags.length ? h('div.flagrow', d.flags.map((f) => h('span.flag', f))) : null,
    d.notes ? h('div.notes', d.notes) : null,
  ];

  return h('div.sheet', h('div.label',
    sheetHead(out ? 'OUTBOUND' : 'RETURN', out ? 'Label 1/2 - way there' : 'Label 2/2 - way back'),
    ruler(),
    h('div.row.r-addr',
      field('side', 'DST ADDR:', 'Where it goes', out ? eventAddr : homeAddr),
      field('side', 'SRC ADDR:', 'Where it is picked up', out ? homeAddr : eventAddr)),
    h('div.row.r-meta',
      field('top', 'Weight:', 'in kilograms', d.weight ? d.weight + ' kg' : '-'),
      dimsField,
      field('top', 'QoS Class:', 'EF = must arrive, AF = should arrive, BE = nice to have',
        d.qos ? [h('span.qos', d.qos), h('span.qosd', QOS[d.qos][1])] : '-'),
      field('top', 'Value:', 'Sum of the payload list in CHF, relevant for Carnet ATA',
        d.items.length ? 'CHF ' + money(d.value) : '-')),
    h('div.lower',
      h('div.row.r-who',
        field('stack', 'Reply-To:', 'Who to call about this', contact.length ? contact : '-'),
        field('stack', 'Payload:', 'What is inside', payload)),
      h('div.row.r-opt',
        field('side', 'Options:', 'Variable length, additional notes', options)),
      h('div.f.qr',
        h('div.kd', h('div.k', 'Frame Dump:'),
          h('div.d', 'Machine-readable, items: see mail')),
        qr ? qr.cloneNode(true) : null)),
    h('div.foot',
      h('div', h('b', 'ID: ' + d.id), h('b', 'FCS: ' + d.fcs), ' Container ID and frame check sequence'),
      h('div', `Label lost or found? ${CONFIG.collectorMail}`))));
}

// Payload list: the precise content for the Carnet ATA, on as many sheets as it needs.
// Every sheet is a complete page of its own (header, IDs, table head), so nothing
// depends on how a browser breaks a table across pages. Rows are placed by
// measuring: a row that no longer fits starts the next sheet.
const LIST_FALLBACK_ROWS = 11; // rows per sheet if measuring is impossible (preview not laid out)

function listSheet(d) {
  const th = (cls, text) => h('th' + cls, text);
  const tbody = h('tbody');
  const table = h('table',
    h('thead', h('tr', th('.num', 'Pos'), th('.num', 'Qty'), th('', 'Description'),
      th('.num', 'CHF / piece'), th('.num', 'CHF total'))),
    tbody);
  const area = h('div.parea', table);
  const boxSub = h('div.t2');
  const footLeft = h('div');
  const logo = h('img');
  logo.src = 'transalpin-bahnhofsschild-primitive.svg';
  logo.alt = 'Transalpin';
  const sheet = h('div.sheet.list', h('div.label.plist',
    h('div.head',
      logo,
      h('div.title', h('div.t1', 'VAN-Transport-Protocol'),
        h('div.t2', `VTP/2.1 - ${CONFIG.event} - one frame = one properly packaged container`)),
      h('div.dir', h('div.t1', 'PAYLOAD'), boxSub)),
    h('div.row.r-meta',
      field('top', 'Container:', 'Name of this frame', dash(d.name)),
      field('top', 'Club / Assembly:', 'Who it belongs to, where it goes',
        d.club === d.dstAssembly ? dash(d.club) : [h('div', dash(d.club)), h('div', dash(d.dstAssembly))]),
      field('top', 'Reply-To:', 'Who to call about this', dash(d.cName)),
      field('top', 'ID / FCS:', 'Same as on the labels', [h('div', d.id), h('div', d.fcs)])),
    area,
    h('div.foot', footLeft,
      h('div', `Content list for the Carnet ATA - ${d.weight ? d.weight + ' kg' : '-'} - ${dimsText(d)}`))));
  return { sheet, area, table, tbody, boxSub, footLeft };
}

// Appends the payload list sheets to `host` (which must be in the document, for measuring).
function appendPayloadList(host, d) {
  const num = (text) => h('td.num', text);
  const rows = d.items.map((it, i) => h('tr',
    num(i + 1), num(it[0] + ' ×'), h('td', it[1]), num(money(it[2])), num(money(round2(it[0] * it[2])))));
  if (!rows.length) rows.push(h('tr', h('td'), h('td'), h('td.empty', 'No items yet'), h('td'), h('td')));
  const total = h('tr.total', h('td'), num(pieces(d) + ' ×'), h('td', 'Total'), h('td'), num(money(d.value)));
  rows.push(total);

  const pages = [];
  const newPage = () => { const p = listSheet(d); host.append(p.sheet); pages.push(p); return p; };
  let page = newPage();
  for (const row of rows) {
    page.tbody.append(row);
    const limit = page.area.clientHeight;
    const count = page.tbody.children.length;
    // 3% reserve: print may wrap a line differently than the small preview.
    const full = limit > 0 ? page.table.offsetHeight > limit * 0.97 : count > LIST_FALLBACK_ROWS;
    if (full && count > 1) {
      row.remove();
      page = newPage();
      page.tbody.append(row);
    }
  }

  pages.forEach((p, i) => {
    p.boxSub.textContent = `List ${i + 1}/${pages.length} - goes inside`;
    p.footLeft.textContent = i < pages.length - 1
      ? 'Continued on the next sheet.'
      : 'Put this list inside the container, on top of the content.';
  });
}

/* ---------- render everything that depends on the current container ---------- */

function render() {
  const c = current();
  const d = sheetData(c);
  const qr = sheetQr(d);
  $('labels').replaceChildren(buildLabel(d, 'out', qr), buildLabel(d, 'back', qr));
  appendPayloadList($('labels'), d);

  // Line totals and grand total in the form.
  const rows = document.querySelectorAll('#items .item-row');
  for (const row of rows) {
    const qty = parseInt(row.querySelector('.i-qty').value, 10) || 0;
    const value = parseFloat(row.querySelector('.i-value').value) || 0;
    row.querySelector('.i-total').textContent = '= ' + money(round2(qty * value));
    row.querySelector('[data-action=remove-item]').disabled = rows.length < 2;
  }
  $('totalValue').textContent = 'CHF ' + money(d.value);

  // A container marked as printed or mailed is locked, so label, mail and data stay in sync.
  const locked = isLocked(c);
  for (const fs of document.querySelectorAll('#form fieldset')) fs.disabled = locked;
  $('lockNote').hidden = !locked;
  $('lockText').textContent = c.cancelled
    ? 'This container is cancelled and does not travel. To bring it back, untick "Cancelled" in step 4 and mail the sheet again.'
    : 'This container is marked as printed or mailed, so it can no longer be changed. To edit it, untick "Printed" and "Mailed" in steps 3 and 4 (or click the status in the list on the left) - and then print and mail it again.';
  $('labels').classList.toggle('cancelled', !!c.cancelled);
  $('withdrawBox').hidden = !(c.everMailed || c.mailed || c.cancelled);
  $('unmailNote').hidden = !(c.everMailed && !c.mailed && !c.cancelled);
  $('stCancelled').checked = !!c.cancelled;

  // Status checkboxes in steps 3 and 4.
  for (const [key, box, note] of [['printed', 'stPrinted', 'printedStale'], ['mailed', 'stMailed', 'mailedStale']]) {
    const st = statusOf(c[key], d.fcs);
    $(box).checked = st !== 'off';
    $(note).hidden = st !== 'stale';
  }

  renderSidebar();
}

const isLocked = (c) => !!(c.printed || c.mailed || c.cancelled);
// A container that was ever marked as mailed is on the collected list. Deleting it here
// would not tell anyone, so it has to be withdrawn (marked as cancelled) first.
const canDelete = (c) => !(c.everMailed || c.mailed) || !!c.cancelled;

// The club of this browser's project: prefilled into new containers, used in export names.
function setClub(name) {
  state.club = String(name || '').trim().slice(0, MAXLEN.club);
  if (!state.club) return;
  for (const c of state.containers) {
    if (isLocked(c) || String(c.club || '').trim()) continue;
    c.club = state.club;
    if (!String(c.dstAssembly || '').trim() && CONFIG.assemblies.includes(state.club)) c.dstAssembly = state.club;
  }
}

// Switch the form to the current container.
function showCurrent() {
  containerToForm(current());
  $('form').classList.remove('validated');
  $('mail').classList.remove('highlight');
  for (const id of ['printNudge', 'mailNudge']) $(id).hidden = true;
  for (const id of ['formError', 'mailError', 'withdrawError']) showError(id, '');
  render();
}

function setStatus(c, key, on) {
  if (key === 'mailed' && on) c.everMailed = true;
  c[key] = on ? sheetData(c).fcs : '';
  save();
  render();
}

/* ---------- export format ---------- */

// One schema for everything that leaves the page: project files, container
// files and the encoded block in the mails. A container file is a project
// file with exactly one container.
const EXPORT_FORMAT = 'transalpin-vtp-export';
const EXPORT_VERSION = 1;

function exportData(containers, kind) {
  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    kind, // 'project' | 'container'
    event: CONFIG.event,
    club: kind === 'container' ? sheetData(containers[0]).club || state.club : state.club,
    exportedAt: new Date().toISOString(),
    containers: containers.map((c) => ({
      sheet: sheetData(c), // same object as in the QR code, plus the items
      packed: !!c.packed,
      printed: c.printed || '',
      mailed: c.mailed || '',
      cancelled: c.cancelled || '',
      everMailed: !!(c.everMailed || c.mailed || c.cancelled),
    })),
  };
}

// "Chaos Computer Club Bern" -> "Chaos-Computer-Club-Bern". The underscore is
// the separator between the parts of a file name, so it never appears inside one.
function fileSlug(text) {
  const map = { ä: 'ae', ö: 'oe', ü: 'ue', Ä: 'Ae', Ö: 'Oe', Ü: 'Ue', ß: 'ss' };
  return String(text || '').replace(/[äöüÄÖÜß]/g, (ch) => map[ch])
    .normalize('NFKD').replace(/[^A-Za-z0-9.-]+/g, '-').replace(/-+/g, '-').replace(/^[-.]+|[-.]+$/g, '')
    || 'unnamed';
}

function exportName(kind, club, name) {
  const parts = [CONFIG.event.toLowerCase(), 'transalpin', fileSlug(club)];
  if (kind === 'container') parts.push(fileSlug(name));
  return `${parts.join('_')}.${kind}.json`;
}

function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = h('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/* ---------- encoded block for the mail ---------- */

// The export data, gzip-compressed and base64-encoded between two marker
// lines. Mail programs re-wrap lines and replace quotes, which breaks plain
// JSON; base64 survives that (the reader ignores everything that is not a
// base64 character, such as line breaks or "> " quote marks).
// The marker lines name the protocol version. The reader accepts any version
// (and the unversioned markers of early test mails): the format inside says what it is.
const ARMOR_BEGIN = '-----BEGIN TRANSALPIN VTP/2.1-----';
const ARMOR_END = '-----END TRANSALPIN VTP/2.1-----';
const ARMOR_RE = /-----BEGIN TRANSALPIN VTP(?:\/[\d.]+)?-----([\s\S]*?)-----END TRANSALPIN VTP(?:\/[\d.]+)?-----/;

async function pipeBytes(bytes, transform) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(transform)).arrayBuffer());
}

async function armor(data) {
  let bytes = new TextEncoder().encode(JSON.stringify(data));
  // Browsers without CompressionStream send the JSON uncompressed; the reader
  // tells the two apart by the gzip signature.
  if (typeof CompressionStream === 'function') {
    try { bytes = await pipeBytes(bytes, new CompressionStream('gzip')); } catch { /* keep uncompressed */ }
  }
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return [ARMOR_BEGIN, ...btoa(bin).match(/.{1,64}/g), ARMOR_END].join('\n');
}

// Content of the first encoded block in `text` as a JSON string, or null if there is none.
async function dearmor(text) {
  const found = ARMOR_RE.exec(text);
  if (!found) return null;
  const b64 = found[1].replace(/[^A-Za-z0-9+/=]/g, '');
  let bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = await pipeBytes(bytes, new DecompressionStream('gzip'));
  return new TextDecoder().decode(bytes);
}

/* ---------- import ---------- */

const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
const MAX_ITEMS = 500;

// Builds a container from one entry of an export. Nothing is trusted: every
// value is converted and cut to what the form itself would accept.
function containerFromEntry(entry) {
  const sheet = entry && typeof entry.sheet === 'object' && entry.sheet;
  if (!sheet) return null;
  const str = (v, max) => (typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, max) : '');
  const c = newContainer();
  for (const f of FIELDS) c[f] = str(sheet[f], MAXLEN[f]);
  c.srcAddr = knownPoint(c.srcAddr);
  c.id = ID_RE.test(sheet.id) ? sheet.id : newId();
  c.qos = QOS[sheet.qos] ? sheet.qos : '';
  c.flags = Array.isArray(sheet.flags)
    ? sheet.flags.filter((x) => typeof x === 'string').slice(0, 20).map((x) => x.slice(0, 40)) : [];
  c.items = (Array.isArray(sheet.items) ? sheet.items : []).slice(0, MAX_ITEMS)
    .filter((it) => Array.isArray(it))
    .map((it) => ({ qty: str(it[0], 6), desc: str(it[1], 80), value: str(it[2], 12) }));
  if (!c.items.length) c.items = [{ qty: '1', desc: '', value: '' }];
  c.packed = entry.packed === true;
  const mark = (v) => (typeof v === 'string' ? v.slice(0, 40) : '');
  c.printed = mark(entry.printed);
  c.mailed = mark(entry.mailed);
  c.cancelled = mark(entry.cancelled);
  c.everMailed = entry.everMailed === true || !!(c.mailed || c.cancelled);
  // True if the data no longer matches its own checksum (file edited by hand or damaged).
  const altered = typeof sheet.fcs === 'string' && sheet.fcs !== sheetData(c).fcs;
  return { c, altered };
}

// A fresh browser holds one untouched container; it makes room for imported ones.
function isPristine(c) {
  const d = sheetData(c);
  return !d.name && !d.items.length && !d.weight && !d.cName && !isLocked(c);
}

const entryJson = (c) => JSON.stringify(exportData([c], 'container').containers);

// Reads project files, container files or saved mail texts. Returns a summary text.
async function importFiles(files) {
  const count = { added: 0, replaced: 0, same: 0, kept: 0, altered: 0 };
  const errors = [];
  let lastId = '';
  for (const file of files) {
    try {
      if (file.size > MAX_IMPORT_BYTES) throw new Error('file is too large');
      const text = await file.text();
      const data = JSON.parse((await dearmor(text)) ?? text);
      if (!data || data.format !== EXPORT_FORMAT) throw new Error('not a Transalpin export');
      if (data.version !== EXPORT_VERSION) throw new Error(`unknown format version ${data.version}`);
      if (!Array.isArray(data.containers) || !data.containers.length) throw new Error('no containers inside');
      if (!state.club && typeof data.club === 'string') setClub(data.club);
      for (const entry of data.containers.slice(0, 1000)) {
        const made = containerFromEntry(entry);
        if (!made) throw new Error('a container entry is broken');
        const { c, altered } = made;
        const at = state.containers.findIndex((x) => x.id === c.id);
        if (at < 0) {
          state.containers.push(c);
          count.added++;
        } else {
          if (entryJson(state.containers[at]) === entryJson(c)) { count.same++; continue; }
          const label = sheetData(c).name || 'Unnamed container';
          if (!confirm(`The container "${label}" (ID ${c.id}) already exists in this browser, with different content or status.\n\n`
            + 'OK = replace it with the imported version\nCancel = keep the version in this browser')) { count.kept++; continue; }
          state.containers[at] = c;
          count.replaced++;
        }
        if (altered) count.altered++;
        lastId = c.id;
      }
    } catch (err) {
      errors.push(`${file.name}: ${err instanceof SyntaxError ? 'not a readable export file' : err.message}`);
    }
  }
  if (count.added || count.replaced) {
    // Drop the empty placeholder of a fresh browser.
    const rest = state.containers.filter((c) => !isPristine(c));
    if (rest.length) state.containers = rest;
    state.currentId = state.containers.some((c) => c.id === lastId) ? lastId : state.containers[0].id;
    save();
    showCurrent();
  }
  const parts = [];
  if (count.added) parts.push(`${count.added} added`);
  if (count.replaced) parts.push(`${count.replaced} replaced`);
  if (count.same) parts.push(`${count.same} already here`);
  if (count.kept) parts.push(`${count.kept} kept as they were`);
  let msg = parts.length ? `Import: ${parts.join(', ')}.` : '';
  if (count.altered) msg += ` ${count.altered} did not match their checksum (changed outside this page) - please check them.`;
  if (errors.length) msg += `${msg ? ' ' : ''}Not imported - ${errors.join('; ')}.`;
  return msg || 'Nothing to import.';
}

/* ---------- transport sheet (mail backup) ---------- */

// Text of the mail for one container. `withdraw` turns it into a withdrawal.
async function sheetText(c, withdraw) {
  const d = sheetData(c);
  const contact = [d.cName, d.cDect && 'DECT ' + d.cDect, d.cMatrix && 'Matrix ' + d.cMatrix,
    d.cPhone && 'Phone ' + d.cPhone].filter(Boolean).join(' / ');
  const data = exportData([c], 'container');
  if (withdraw) data.containers[0].cancelled = new Date().toISOString();
  const lines = [
    withdraw
      ? 'Transalpin VAN-Transport-Protocol - WITHDRAWAL'
      : 'Transalpin VAN-Transport-Protocol - transport sheet',
    '',
    ...(withdraw ? ['This container is WITHDRAWN: it does not travel with the van.', ''] : []),
    `ID:         ${d.id}`,
    `FCS:        ${d.fcs}`,
    `CONTAINER:  ${d.name}`,
    `CLUB:       ${d.club}`,
    `DST ADDR:   ${d.dstLocation} / Habitat: ${d.dstHabitat} / Assembly: ${d.dstAssembly}`,
    `SRC ADDR:   ${d.srcAddr}`,
    `WEIGHT:     ${d.weight} kg`,
    `FRAME SIZE: ${d.dimL} x ${d.dimW} x ${d.dimH} cm (L x W x H)`,
    `QOS CLASS:  ${d.qos}${QOS[d.qos] ? ` (${QOS[d.qos][1]})` : ''}`,
    `REPLY-TO:   ${contact}`,
    `OPTIONS:    ${d.flags.join(', ') || '-'}`,
    `NOTES:      ${d.notes.replace(/\s*\n\s*/g, ' | ') || '-'}`,
    '',
    'PAYLOAD LIST:',
    ...d.items.map((it, i) =>
      `${String(i + 1).padStart(3)}. ${it[0]} x ${it[1]} - CHF ${money(it[2])} each = CHF ${money(round2(it[0] * it[2]))}`),
    `VALUE:      CHF ${money(d.value)} total, ${pieces(d)} pieces`,
    '',
    'Machine-readable copy, please leave as is:',
    await armor(data),
  ];
  return lines.join('\n');
}

const mailSubject = (d, withdraw) =>
  `[Transalpin VTP] ${withdraw ? 'WITHDRAWN - ' : ''}${d.club} - ${d.name} (${d.id}, ${d.fcs})`;

// Own e-mail address from step 4, or '' after pointing the user at the field.
function ownEmail(errorId) {
  const email = $('email');
  if (email.value.trim() && email.checkValidity()) return email.value.trim();
  showError(errorId, 'Please enter your own e-mail address first (step 4), so you get a copy of the mail in CC.');
  email.focus();
  return '';
}

// The mail goes to the collector; the member gets a copy in CC.
function openMail(cc, subject, body) {
  location.href = `mailto:${encodeURIComponent(CONFIG.collectorMail)}`
    + `?cc=${encodeURIComponent(cc)}`
    + `&subject=${encodeURIComponent(subject)}`
    + `&body=${encodeURIComponent(body)}`;
}

async function copyText(button, text, errorId) {
  const label = button.textContent;
  try {
    await navigator.clipboard.writeText(text);
    button.replaceChildren(svgIcon('check'), 'Copied');
    setTimeout(() => { button.textContent = label; }, 2000);
    return true;
  } catch {
    showError(errorId, 'Copying was blocked by the browser. Please use the e-mail draft instead.');
    return false;
  }
}

function showError(id, msg) {
  $(id).textContent = msg;
  $(id).hidden = !msg;
}

// Returns true if the form is complete; otherwise points the user at the first problem.
function validate(errorId) {
  const form = $('form');
  if (current().cancelled) {
    showError(errorId, 'This container is cancelled. Untick "Cancelled" in step 4 to bring it back.');
    return false;
  }
  // Disabled fields are skipped by the browser's validation, so unlock for the check.
  const locked = isLocked(current());
  const sets = [...form.querySelectorAll('fieldset')];
  for (const fs of sets) fs.disabled = false;
  const ok = form.checkValidity();
  if (ok) showError(errorId, '');
  else if (locked) {
    showError(errorId, 'The form is not complete, but this container is locked. Untick "Printed" and "Mailed" to edit it.');
  } else {
    const first = form.querySelector(':invalid:not(fieldset)');
    showError(errorId, 'The form is not complete yet - please check the highlighted fields.');
    form.classList.add('validated');
    form.reportValidity();
    first?.scrollIntoView({ block: 'center' });
  }
  for (const fs of sets) fs.disabled = locked;
  return ok;
}

/* ---------- theme: light by default, dark on request ---------- */

const THEME_KEY = 'transalpin-vtp-theme';

function initTheme() {
  let choice = 'light';
  try {
    if (localStorage.getItem(THEME_KEY) === 'dark') choice = 'dark';
  } catch { /* private mode: stay light */ }

  const apply = () => {
    document.documentElement.dataset.theme = choice;
    for (const b of document.querySelectorAll('[data-theme-choice]')) {
      b.setAttribute('aria-pressed', String(b.dataset.themeChoice === choice));
    }
  };

  for (const b of document.querySelectorAll('[data-theme-choice]')) {
    b.replaceChildren(svgIcon(b.dataset.themeChoice === 'dark' ? 'moon' : 'sun'));
    b.addEventListener('click', () => {
      choice = b.dataset.themeChoice;
      try {
        if (choice === 'dark') localStorage.setItem(THEME_KEY, choice);
        else localStorage.removeItem(THEME_KEY);
      } catch { /* not persisted */ }
      apply();
    });
  }
  apply();
}

/* ---------- submission deadline ---------- */

// "Monday, 07.12.2026, 18:00 CET"
function deadlineText(date) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Zurich', weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short',
  }).formatToParts(date).map((p) => [p.type, p.value]));
  return `${parts.weekday}, ${parts.day}.${parts.month}.${parts.year}, ${parts.hour}:${parts.minute} ${parts.timeZoneName}`;
}

// "4 days, 05:12:33" until `end`; '' once it has passed.
function countdownText(end, now) {
  const left = Math.floor((end - now) / 1000);
  if (left < 0) return '';
  const two = (n) => String(n).padStart(2, '0');
  const days = Math.floor(left / 86400);
  return `${days} ${days === 1 ? 'day' : 'days'}, ${two(Math.floor(left / 3600) % 24)}:${two(Math.floor(left / 60) % 60)}:${two(left % 60)}`;
}

const MAIL_BUTTONS = ['btnMail', 'btnCopy', 'btnWithdraw', 'btnWithdrawCopy'];
let deadlinePassed = false;

function initDeadline() {
  const end = new Date(CONFIG.deadline);
  if (Number.isNaN(end.getTime())) return;
  const text = deadlineText(end);
  for (const el of document.querySelectorAll('.deadline-date')) el.textContent = text;
  const box = $('deadline');
  box.hidden = false;
  box.title = text;
  const tick = () => {
    const left = countdownText(end, Date.now());
    $('deadlineCount').textContent = left || 'passed';
    box.classList.toggle('passed', !left);
    box.classList.toggle('soon', !!left && end - Date.now() < 86400000);
    // After the deadline no sheet, change or withdrawal counts any more: no more mails.
    deadlinePassed = !left;
    for (const id of MAIL_BUTTONS) $(id).disabled = deadlinePassed;
    $('deadlinePassed').hidden = !deadlinePassed;
  };
  tick();
  setInterval(tick, 1000);
}

/* ---------- help texts behind question marks ---------- */

// Turns every <span class="help">text</span> into a "?" button with a tooltip.
// The tooltip shows on hover and on keyboard focus; a click or tap pins it
// until the next click elsewhere or Escape.
function initHelp() {
  const closeAll = () => {
    for (const el of document.querySelectorAll('.help.open')) el.classList.remove('open');
  };
  const open = (el) => {
    closeAll();
    el.classList.add('open');
    // Placed by hand, so it is never cut off by the window or a scrolling sidebar.
    const tip = el.querySelector('.tip');
    const r = el.querySelector('.help-btn').getBoundingClientRect();
    const w = tip.offsetWidth;
    const hgt = tip.offsetHeight;
    const left = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, window.innerWidth - w - 8));
    const below = r.bottom + 4;
    const top = below + hgt > window.innerHeight - 8 && r.top - 4 - hgt >= 8 ? r.top - 4 - hgt : below;
    tip.style.left = left + 'px';
    tip.style.top = top + 'px';
  };

  let n = 0;
  for (const el of document.querySelectorAll('span.help')) {
    const tip = h('span.tip');
    tip.append(...el.childNodes);
    tip.id = 'help' + (++n);
    tip.setAttribute('role', 'tooltip');
    const btn = h('button.plain.help-btn', '?');
    btn.type = 'button';
    btn.setAttribute('aria-label', 'Help');
    btn.setAttribute('aria-describedby', tip.id);
    el.append(btn, tip);

    el.addEventListener('mouseenter', () => open(el));
    el.addEventListener('mouseleave', () => { if (!el.dataset.pinned) el.classList.remove('open'); });
    btn.addEventListener('focus', () => open(el));
    btn.addEventListener('blur', () => { delete el.dataset.pinned; el.classList.remove('open'); });
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      el.dataset.pinned = '1';
      btn.focus();
      open(el);
    });
  }
  document.addEventListener('pointerdown', (e) => {
    for (const el of document.querySelectorAll('.help.open')) {
      if (!el.contains(e.target)) { delete el.dataset.pinned; el.classList.remove('open'); }
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    for (const el of document.querySelectorAll('.help')) delete el.dataset.pinned;
    closeAll();
  });
  // The tooltip does not follow its button while the page scrolls.
  window.addEventListener('scroll', (e) => {
    if (e.target.closest?.('.tip')) return;
    for (const el of document.querySelectorAll('.help')) delete el.dataset.pinned;
    closeAll();
  }, true);
}

/* ---------- wiring ---------- */

function addContainer() {
  const c = newContainer(current());
  state.containers.push(c);
  state.currentId = c.id;
  save();
  showCurrent();
  $('name').closest('.step').scrollIntoView({ behavior: 'smooth', block: 'start' });
  $('name').focus({ preventScroll: true });
}

function init() {
  for (const [listId, names] of [['assemblies', CONFIG.assemblies], ['clubs', CONFIG.clubs],
    ['srcAddr', CONFIG.aggregationPoints]]) {
    for (const name of names) {
      const o = document.createElement('option');
      o.value = name;
      if (listId === 'srcAddr') o.textContent = name;
      $(listId).append(o);
    }
  }
  for (const flag of CONFIG.flags) {
    const cb = h('input');
    cb.type = 'checkbox'; cb.name = 'flag'; cb.value = flag;
    $('flags').append(h('label.radio', cb, h('span', flag)));
  }

  initTheme();
  initHelp();
  initDeadline();
  load();
  save();
  showCurrent();

  // Club of this project: asked once, changeable from the sidebar.
  const askClub = () => {
    $('clubInput').value = state.club;
    if (typeof $('clubDialog').showModal === 'function') $('clubDialog').showModal();
  };
  $('clubForm').addEventListener('submit', () => {
    setClub($('clubInput').value);
    save();
    showCurrent();
  });
  $('btnClub').addEventListener('click', askClub);
  if (!state.club) askClub();

  // Any edit goes straight into the current container and into the browser's storage.
  document.addEventListener('input', (e) => {
    if (['stPrinted', 'stMailed', 'stCancelled', 'clubInput', 'importFile'].includes(e.target.id)) return; // handled below
    formToContainer(current());
    save();
    render();
  });

  $('stPrinted').addEventListener('change', (e) => setStatus(current(), 'printed', e.target.checked));
  $('stMailed').addEventListener('change', (e) => setStatus(current(), 'mailed', e.target.checked));

  // Sidebar: select, status chips, delete.
  $('containers').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const c = state.containers.find((x) => x.id === btn.dataset.id);
    if (!c) return;
    const action = btn.dataset.action;
    if (action === 'select') {
      state.currentId = c.id;
      save();
      showCurrent();
    } else if (action === 'toggle-printed' || action === 'toggle-mailed') {
      const key = action.slice('toggle-'.length);
      setStatus(c, key, !c[key]);
    } else if (action === 'export') {
      const d = sheetData(c);
      download(exportName('container', d.club || state.club, d.name),
        JSON.stringify(exportData([c], 'container'), null, 2) + '\n');
    } else if (action === 'delete') {
      const label = sheetData(c).name || 'Unnamed container';
      if (!canDelete(c)) {
        // Show the way out instead: the withdrawal section of this container.
        state.currentId = c.id;
        save();
        showCurrent();
        $('withdrawBox').scrollIntoView({ behavior: 'smooth', block: 'center' });
        showError('withdrawError', `"${label}" was marked as mailed, so it is on our list and cannot simply be deleted. `
          + 'If it is not coming after all, send the withdrawal mail and tick "Cancelled" - then it can be deleted. '
          + 'If you only want to correct it, edit it and mail it again.');
        return;
      }
      if (!confirm(c.cancelled
        ? `Delete the cancelled container "${label}" from this browser?\n\nOnly do this if the withdrawal mail was really sent. This cannot be undone.`
        : `Delete the container "${label}" from this browser? This cannot be undone.`)) return;
      state.containers = state.containers.filter((x) => x !== c);
      if (!state.containers.length) state.containers = [newContainer(c)];
      if (state.currentId === c.id) state.currentId = state.containers[0].id;
      save();
      showCurrent();
    }
  });

  $('btnNewSide').addEventListener('click', addContainer);
  $('btnNew').addEventListener('click', addContainer);

  // Items of the current container.
  $('btnAddItem').addEventListener('click', () => {
    const c = current();
    formToContainer(c);
    c.items.push({ qty: '1', desc: '', value: '' });
    save();
    renderItems(c);
    render();
    $('items').lastElementChild.querySelector('.i-desc').focus();
  });
  $('items').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action=remove-item]');
    if (!btn) return;
    btn.closest('.item-row').remove();
    formToContainer(current());
    save();
    render();
  });

  $('form').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!validate('formError')) return;
    render();
    window.print();
  });

  window.addEventListener('afterprint', () => {
    $('printNudge').hidden = false;
    $('mail').classList.add('highlight');
  });

  $('btnMail').addEventListener('click', async () => {
    if (deadlinePassed) return;
    if (!validate('mailError')) return;
    const own = ownEmail('mailError');
    if (!own) return;
    const c = current();
    openMail(own, mailSubject(sheetData(c), false), await sheetText(c, false));
    $('mailNudge').hidden = false;
  });

  $('btnCopy').addEventListener('click', async () => {
    if (deadlinePassed) return;
    if (!validate('mailError')) return;
    if (await copyText($('btnCopy'), await sheetText(current(), false), 'mailError')) $('mailNudge').hidden = false;
  });

  // Withdrawal: a mailed container is cancelled by mail, never deleted.
  $('btnWithdraw').addEventListener('click', async () => {
    if (deadlinePassed) return;
    showError('withdrawError', '');
    const own = ownEmail('withdrawError');
    if (!own) return;
    const c = current();
    openMail(own, mailSubject(sheetData(c), true), await sheetText(c, true));
  });
  $('btnWithdrawCopy').addEventListener('click', async () => {
    if (deadlinePassed) return;
    showError('withdrawError', '');
    await copyText($('btnWithdrawCopy'), await sheetText(current(), true), 'withdrawError');
  });
  $('stCancelled').addEventListener('change', (e) => {
    const c = current();
    c.cancelled = e.target.checked ? new Date().toISOString() : '';
    save();
    showCurrent();
  });

  // FAQ
  for (const el of document.querySelectorAll('#faqMail, .collector-mail')) el.textContent = CONFIG.collectorMail;
  $('btnFaqClose').append(svgIcon('x'));
  const openFaq = () => { if (typeof $('faqDialog').showModal === 'function') $('faqDialog').showModal(); };
  $('btnFaq').addEventListener('click', openFaq);
  $('btnFaqFoot').addEventListener('click', openFaq);
  $('btnFaqClose').addEventListener('click', () => $('faqDialog').close());
  // A click on the dimmed area around the dialog closes it.
  $('faqDialog').addEventListener('click', (e) => { if (e.target === $('faqDialog')) $('faqDialog').close(); });

  // Export and import.
  const ioMsg = (text) => { $('ioMsg').textContent = text; $('ioMsg').hidden = !text; };
  $('btnExportProject').addEventListener('click', () => {
    if (!state.club) { askClub(); ioMsg('Please choose your club first - it is part of the file name.'); return; }
    download(exportName('project', state.club), JSON.stringify(exportData(state.containers, 'project'), null, 2) + '\n');
    ioMsg(`Exported ${state.containers.length} ${state.containers.length === 1 ? 'container' : 'containers'}.`);
  });
  $('btnImport').addEventListener('click', () => $('importFile').click());
  $('btnDialogImport').addEventListener('click', () => { $('clubDialog').close(); $('importFile').click(); });
  $('importFile').addEventListener('change', async (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    if (files.length) ioMsg(await importFiles(files));
  });
}

init();
