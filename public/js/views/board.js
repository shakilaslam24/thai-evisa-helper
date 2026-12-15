/**
 * The pipeline board — every open file as a card, in the column of its status.
 *
 * A list tells you what exists; a board tells you where the work is piling up.
 * Dragging a card is the same PATCH the status dropdown sends, so every rule
 * already built still applies — including the one that refuses to reopen a
 * finished file without being asked twice.
 *
 * Dragging is built on pointer events rather than HTML5 drag-and-drop. That API
 * does not fire on a touch screen at all, and a board you cannot use at the
 * counter is no board at all. Pointer events cover mouse, finger and pen with
 * the same code. On touch the drag begins after a short press, so an ordinary
 * swipe still scrolls the columns; every card also carries a "Move →" button,
 * which is the path for anyone using a keyboard or a screen reader.
 */
import { el, clear, badge, fmtDate, money, toast, toastError, confirmDialog, modal, closeModal } from '../ui.js';
import { api, qs } from '../api.js';
import { store, can } from '../store.js';
import { navigate } from '../router.js';

/** Finished states, kept in one place and matching the server's own rule. */
const CLOSED = ['Approved', 'Rejected', 'Delivered', 'Completed'];

/** Tone per column, so the eye finds trouble without reading. */
const TONE = {
  'Documents Pending': 'warn',
  'Additional Documents Required': 'warn',
  'Interview Called': 'info',
  Approved: 'ok',
  Rejected: 'danger',
  Delivered: 'ok',
  Completed: 'ok',
  Hold: 'danger',
};

const isTouch = () => window.matchMedia('(hover: none)').matches || 'ontouchstart' in window;

export function pipelineBoard({ query, onQueryChange }) {
  const host = el('div', { class: 'board-wrap' });
  const statuses = store.enums.file_statuses || [];

  async function move(file, status, cardNode) {
    const reopening = CLOSED.includes(file.status) && !CLOSED.includes(status);
    if (reopening && !await confirmDialog(
      `${file.reference_no} is marked ${file.status}. Reopen it as “${status}”?\n\n`
      + 'The completion date will be cleared, and the client sees the new status on the tracking page.',
      { title: 'Reopen this file?' },
    )) return;
    // Move the card first: the server is a few milliseconds away and a board
    // that lags behind the pointer feels broken.
    cardNode?.classList.add('is-saving');
    try {
      await api.patch(`/api/files/${file.id}/status`, { status, reopen: reopening });
      toast(reopening ? `${file.reference_no} reopened as ${status}` : `${file.reference_no} → ${status}`);
      load();
    } catch (err) {
      toastError(err);
      load();                       // put it back where the server says it is
    }
  }

  /* --------------------------- dragging a card --------------------------- */

  const DRAG_THRESHOLD = 6;        // px of movement before it counts as a drag
  const TOUCH_HOLD_MS = 220;       // press-and-hold before a finger starts dragging
  const EDGE_ZONE = 90;            // px from an edge where the board starts scrolling
  const EDGE_SPEED = 22;           // px per frame at the very edge
  let drag = null;

  /**
   * Scrolls the board while a card is held near its edge.
   *
   * Twelve stages are far wider than any screen -- on a laptop, seven of the
   * columns are off to the right -- so without this a card simply cannot be
   * dragged to Approved or Completed: the target is not on screen to drop it
   * on. Holding the card near an edge now pulls the board along, the way a
   * board like this is expected to behave.
   */
  function edgeScroll(d, x) {
    const board = d.board;
    if (!board) return;
    const box = board.getBoundingClientRect();
    let speed = 0;
    if (x < box.left + EDGE_ZONE) speed = -EDGE_SPEED * Math.min(1, (box.left + EDGE_ZONE - x) / EDGE_ZONE);
    else if (x > box.right - EDGE_ZONE) speed = EDGE_SPEED * Math.min(1, (x - (box.right - EDGE_ZONE)) / EDGE_ZONE);

    if (!speed) { stopEdgeScroll(d); return; }
    d.edgeSpeed = speed;
    if (d.edgeFrame) return;
    const step = () => {
      if (!drag || !d.edgeSpeed) { d.edgeFrame = 0; return; }
      const before = board.scrollLeft;
      board.scrollLeft += d.edgeSpeed;
      // Stop at either end rather than spinning a frame loop for nothing.
      if (board.scrollLeft === before) { d.edgeFrame = 0; return; }
      d.edgeFrame = requestAnimationFrame(step);
    };
    d.edgeFrame = requestAnimationFrame(step);
  }

  function stopEdgeScroll(d) {
    d.edgeSpeed = 0;
    if (d.edgeFrame) { cancelAnimationFrame(d.edgeFrame); d.edgeFrame = 0; }
  }

  /**
   * The column a point belongs to.
   *
   * There are live gaps between the columns, and the board keeps a little
   * padding under them, so a card let go a few pixels off a column used to
   * do nothing at all -- the card simply sprang back with no explanation.
   * Anywhere inside the board now counts as the column in that stripe.
   */
  function columnUnder(x, y, from) {
    const el = document.elementFromPoint(x, y);
    const hit = el ? el.closest('.bcol') : null;
    if (hit) return hit;
    const board = from || (el && el.closest('.board'));
    if (!board) return null;
    const box = board.getBoundingClientRect();
    if (x < box.left || x > box.right || y < box.top || y > box.bottom) return null;
    return [...board.querySelectorAll('.bcol')].find((c) => {
      const r = c.getBoundingClientRect();
      return x >= r.left - 7 && x <= r.right + 7;
    }) || null;
  }

  function endDrag(commit) {
    if (!drag) return;
    const d = drag;
    drag = null;
    clearTimeout(d.holdTimer);
    stopEdgeScroll(d);
    d.ghost?.remove();
    d.node.classList.remove('is-dragging');
    document.querySelectorAll('.bcol.is-over').forEach((c) => c.classList.remove('is-over'));
    document.body.classList.remove('is-dragging-card');
    try { d.node.releasePointerCapture(d.pointerId); } catch { /* already gone */ }
    if (!commit || !d.started) return;
    const col = columnUnder(d.lastX, d.lastY, d.board);
    const status = col?.dataset.status;
    if (status && status !== d.file.status) move(d.file, status, d.node);
  }

  function beginDrag(d) {
    d.started = true;
    d.board = d.node.closest('.board');
    d.node.classList.add('is-dragging');
    document.body.classList.add('is-dragging-card');
    const box = d.node.getBoundingClientRect();
    d.offsetX = d.startX - box.left;
    d.offsetY = d.startY - box.top;
    const ghost = d.node.cloneNode(true);
    ghost.classList.add('bcard--ghost');
    ghost.style.width = `${box.width}px`;
    document.body.append(ghost);
    d.ghost = ghost;
    positionGhost(d, d.startX, d.startY);
  }

  function positionGhost(d, x, y) {
    d.ghost.style.transform = `translate(${x - d.offsetX}px, ${y - d.offsetY}px)`;
  }

  function attachDrag(node, file) {
    if (!can('files')) return;
    node.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      if (e.target.closest('.bcard__move')) return;        // the button is not a handle
      drag = {
        file, node, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY,
        lastX: e.clientX, lastY: e.clientY, started: false, moved: false,
        touch: e.pointerType !== 'mouse',
      };
      try { node.setPointerCapture(e.pointerId); } catch { /* not fatal */ }
      // A finger has to rest a moment first, so scrolling the board still works.
      if (drag.touch) drag.holdTimer = setTimeout(() => { if (drag && !drag.moved) beginDrag(drag); }, TOUCH_HOLD_MS);
    });

    node.addEventListener('pointermove', (e) => {
      if (!drag || drag.pointerId !== e.pointerId) return;
      drag.lastX = e.clientX;
      drag.lastY = e.clientY;
      const far = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > DRAG_THRESHOLD;
      if (far) drag.moved = true;
      if (!drag.started) {
        // A finger that moves before the hold completes is scrolling, not dragging.
        if (drag.touch) { if (far) { clearTimeout(drag.holdTimer); endDrag(false); } return; }
        if (!far) return;
        beginDrag(drag);
      }
      e.preventDefault();
      positionGhost(drag, e.clientX, e.clientY);
      edgeScroll(drag, e.clientX);
      document.querySelectorAll('.bcol.is-over').forEach((c) => c.classList.remove('is-over'));
      const col = columnUnder(e.clientX, e.clientY, drag.board);
      if (col && col.dataset.status !== drag.file.status) col.classList.add('is-over');
    });

    node.addEventListener('pointerup', (e) => {
      if (!drag || drag.pointerId !== e.pointerId) return;
      const wasDragging = drag.started;
      endDrag(true);
      // A press that never became a drag is a click: open the file.
      if (!wasDragging && !e.target.closest('.bcard__move')) navigate(`/files/${file.id}`);
    });
    node.addEventListener('pointercancel', () => endDrag(false));
  }

  function card(file) {
    const due = Number(file.missing_documents) || 0;
    const node = el('article', {
      class: 'bcard', tabindex: '0', role: 'button',
      'aria-label': `${file.reference_no} — ${file.customer_name || 'no customer'}, ${file.status}`,
      onKeyDown: (e) => {
        if (e.key === 'Enter') navigate(`/files/${file.id}`);
        if (e.key === 'm' || e.key === 'M') { e.preventDefault(); openMovePicker(file); }
      },
    }, [
      el('div', { class: 'bcard__top' }, [
        el('span', { class: 'bcard__ref', text: file.reference_no || `#${file.id}` }),
        file.payment_status === 'Paid'
          ? el('span', { class: 'bcard__paid', title: 'Fully paid', text: '✓' })
          : (file.payment_status === 'Partial Paid'
            ? el('span', { class: 'bcard__part', title: 'Partly paid', text: '◐' })
            : null),
      ]),
      el('div', { class: 'bcard__name', text: file.customer_name || 'No customer' }),
      el('div', { class: 'bcard__meta', text: [file.country, file.service_type].filter(Boolean).join(' · ') }),
      (file.interview_date || due) ? el('div', { class: 'bcard__flags' }, [
        file.interview_date ? el('span', { class: 'bflag bflag--info',
          text: `Interview ${fmtDate(file.interview_date)}` }) : null,
        due ? el('span', { class: 'bflag bflag--warn', text: `${due} doc${due > 1 ? 's' : ''} missing` }) : null,
      ]) : null,
      el('div', { class: 'bcard__foot' }, [
        el('span', { class: 'bcard__who', text: file.assigned_name || 'Unassigned' }),
        can('files') ? el('button', {
          class: 'bcard__move', type: 'button', text: 'Move →', title: 'Move to another stage (or press M)',
          onClick: (e) => { e.stopPropagation(); openMovePicker(file); },
        }) : null,
      ]),
    ]);
    attachDrag(node, file);
    return node;
  }

  /** The phone's answer to dragging. */
  function openMovePicker(file) {
    modal({
      title: `Move ${file.reference_no}`,
      body: el('div', { class: 'movelist' }, statuses.map((s) => el('button', {
        class: `btn btn--block${s === file.status ? ' btn--primary' : ''}`,
        type: 'button', text: s, disabled: s === file.status,
        onClick: () => { closeModal(); move(file, s); },
      }))),
    });
  }

  function column(status, files) {
    const body = el('div', { class: 'bcol__body' },
      files.length ? files.map(card) : el('div', { class: 'bcol__empty', text: 'Nothing here' }));

    return el('section', {
      class: `bcol bcol--${TONE[status] || 'plain'}`,
      'data-status': status,
    }, [
      el('header', { class: 'bcol__head' }, [
        el('span', { class: 'bcol__name', text: status }),
        el('span', { class: 'bcol__count', text: String(files.length) }),
      ]),
      body,
    ]);
  }

  async function load() {
    clear(host).append(el('div', { class: 'spinner' }));
    try {
      // The board shows the whole pipeline at once, so it asks for more rows
      // than a page of the list would — and says so when there are more.
      const res = await api.get(`/api/files${qs({ ...query, limit: 200, page: 1 })}`);
      const byStatus = new Map(statuses.map((s) => [s, []]));
      for (const f of res.data) {
        if (!byStatus.has(f.status)) byStatus.set(f.status, []);
        byStatus.get(f.status).push(f);
      }
      clear(host);
      if (res.total > res.data.length) {
        host.append(el('div', { class: 'board-note' }, [
          el('span', { text: `Showing ${res.data.length} of ${res.total} files. ` }),
          el('button', { class: 'btn btn--sm btn--ghost', text: 'Narrow with a filter',
            onClick: () => document.querySelector('.card__head input[type="search"]')?.focus() }),
        ]));
      }
      host.append(el('div', { class: 'board' },
        [...byStatus.entries()].map(([status, files]) => column(status, files))));
      if (can('files')) {
        host.append(el('p', { class: 'faint small board-hint',
          text: isTouch()
            ? 'Press and hold a card to drag it, or use its Move button.'
            : 'Drag a card to another column, or use its Move button.' }));
      }
    } catch (err) {
      clear(host).append(el('div', { class: 'empty', text: err.message }));
    }
  }

  load();
  return { node: host, reload: load };
}
