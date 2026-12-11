/*
 * apps/cv.js — the CV viewer. Renders the PDF with a vendored PDF.js onto a <canvas> (one page at a
 * time, on a grey desk with a hard shadow) so it looks the same everywhere, including phones where
 * <iframe>/<object> PDFs come up blank. Zoom and page buttons live in the XP toolbar.
 * If PDF.js can't load or render, the fallback message shows (download still works).
 */

import { $ } from '../core/dom.js';

const URL_PDF = 'resume/Alan-Acevedo-CV.pdf';
const ZOOM_STEP = 1.25, ZOOM_MIN = 0.5, ZOOM_MAX = 4;

export async function mount() {
  const body = $('#win-cv .cv-body');
  const desk = $('.cv-desk', body);
  const canvas = $('.cv-page', body);
  const pager = $('.cv-pager', body);
  const prev = $('[data-act="prev"]', body), next = $('[data-act="next"]', body);
  const zoomOut = $('[data-act="zoom-out"]', body), zoomIn = $('[data-act="zoom-in"]', body);
  const fit = $('[data-act="fit"]', body);
  const zoomBox = $('.cv-zoom', body);

  let pdf = null, page = 1, zoom = 1, fitWidth = true, task = null, pending = false;

  const fail = () => body.classList.add('cv-failed');

  async function render() {
    if (!pdf) return;
    if (task) { pending = true; return; }       // one render at a time; redo with the latest state after
    const pg = await pdf.getPage(page);
    const base = pg.getViewport({ scale: 1 });
    const avail = Math.max(120, desk.clientWidth - 24);
    const cssScale = (fitWidth ? avail / base.width : zoom);
    if (fitWidth) zoom = cssScale;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const vp = pg.getViewport({ scale: cssScale * dpr });
    canvas.width = Math.floor(vp.width); canvas.height = Math.floor(vp.height);
    canvas.style.width = Math.floor(vp.width / dpr) + 'px';
    canvas.style.height = Math.floor(vp.height / dpr) + 'px';
    task = pg.render({ canvasContext: canvas.getContext('2d'), viewport: vp });
    try { await task.promise; } catch { /* superseded or failed: nothing to draw */ }
    task = null;
    pager.textContent = `${page} / ${pdf.numPages}`;
    prev.disabled = page <= 1; next.disabled = page >= pdf.numPages;
    zoomOut.disabled = zoom <= ZOOM_MIN; zoomIn.disabled = zoom >= ZOOM_MAX;
    zoomBox.textContent = Math.round(zoom * 100) + '%';              // the zoom in use, fitted or chosen
    fit.setAttribute('aria-pressed', String(fitWidth));
    if (pending) { pending = false; render(); }
  }

  body.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!pdf || !act) return;
    if (act === 'prev' && page > 1) { page--; desk.scrollTop = 0; }
    else if (act === 'next' && page < pdf.numPages) { page++; desk.scrollTop = 0; }
    else if (act === 'zoom-in') { fitWidth = false; zoom = Math.min(ZOOM_MAX, zoom * ZOOM_STEP); }
    else if (act === 'zoom-out') { fitWidth = false; zoom = Math.max(ZOOM_MIN, zoom / ZOOM_STEP); }
    else if (act === 'fit') fitWidth = true;
    else return;
    render();
  });

  new ResizeObserver(() => { if (fitWidth) render(); }).observe(desk);

  try {
    const lib = await import('../../vendor/pdfjs/pdf.min.mjs');
    lib.GlobalWorkerOptions.workerSrc = new URL('../../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
    pdf = await lib.getDocument(URL_PDF).promise;
    body.classList.add('cv-ready');
    render();
  } catch (e) {
    console.error('CV viewer failed', e);
    fail();
    throw e;                                    // lets main.js retry the next time the window opens
  }
}
