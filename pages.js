const pageTool = id => document.getElementById(id);
const pageList = pageTool('page-list');
const pageGrid = pageTool('page-grid');
const rosterDialog = pageTool('roster-dialog');
const rosterPaste = pageTool('roster-paste');
let thumbnailObserver;
let thumbnailTask;
let thumbnailRevision = 0;
let pendingThumbnails = new Set();
let thumbnailDraining = false;

function stopThumbnails() {
    thumbnailRevision++;
    thumbnailObserver?.disconnect();
    thumbnailTask?.cancel();
    pendingThumbnails.clear();
}

async function drawPendingThumbnails() {
    if (thumbnailDraining) return;
    thumbnailDraining = true;
    try {
        for (const card of pendingThumbnails) {
            pendingThumbnails.delete(card);
            const revision = thumbnailRevision;
            const doc = state.pdfDoc;
            try {
                const page = await doc.getPage(Number(card.dataset.page));
                if (revision !== thumbnailRevision) continue;
                const surface = card.querySelector('canvas');
                const base = page.getViewport({scale: 1});
                const viewport = page.getViewport({scale: 480 / Math.max(base.width, base.height)});
                surface.width = Math.ceil(viewport.width);
                surface.height = Math.ceil(viewport.height);
                thumbnailTask = page.render({canvasContext: surface.getContext('2d'), viewport});
                await thumbnailTask.promise;
                if (revision === thumbnailRevision) card.dataset.rendered = 'true';
            } catch (error) {
                if (revision === thumbnailRevision) {
                    card.querySelector('.thumbnail-status').textContent = '画像を表示できません';
                    console.warn(error);
                }
            } finally {
                thumbnailTask = null;
            }
        }
    } finally {
        thumbnailDraining = false;
    }
}

function setPageView(list) {
    if (list && !state.pdfDoc) return;
    pageList.hidden = !list;
    workspace.hidden = list;
    pageTool('editor-controls').hidden = list;
    for (const [id, active] of [['view-pages', list], ['view-editor', !list]]) {
        pageTool(id).classList.toggle('active', active);
        pageTool(id).setAttribute('aria-pressed', String(active));
    }
    stopThumbnails();
    if (list) {
        if (!pageGrid.childElementCount) buildPageCards();
        thumbnailObserver = new IntersectionObserver(entries => {
            for (const {target, isIntersecting} of entries) {
                if (isIntersecting && !target.dataset.rendered) pendingThumbnails.add(target);
                if (!isIntersecting) pendingThumbnails.delete(target);
            }
            void drawPendingThumbnails();
        }, {rootMargin: '150px'});
        for (const card of pageGrid.children) thumbnailObserver.observe(card);
    }
    syncPageTools();
    window.scrollTo(0, 0);
}

function buildPageCards() {
    for (let pageNum = 1; pageNum <= state.numPages; pageNum++) {
        const page = state.pdfDoc.pageInfo[pageNum - 1];
        const source = getSourcePageInfo(state.pdfDoc, pageNum);
        const card = document.createElement('article');
        card.className = 'page-card';
        card.dataset.page = pageNum;
        card.innerHTML = '<button type="button"><span class="page-thumb"><canvas aria-hidden="true"></canvas><i hidden></i></span><span class="page-title"></span><span class="thumbnail-status"></span></button><label><input type="checkbox"> 出力</label><span class="page-roster"></span><span class="page-frame"></span>';
        card.querySelector('.page-thumb').style.aspectRatio = page.width / page.height;
        card.querySelector('.page-title').textContent = state.pdfDoc.sources.length > 1
            ? `${pageNum}ページ · ${source.name} ${source.localPageNum}ページ` : `${pageNum}ページ`;
        card.querySelector('button').onclick = () => {
            state.pageNum = pageNum;
            setPageView(false);
            void renderAndUI();
            pageInput.focus({preventScroll: true});
        };
        const checkbox = card.querySelector('input');
        checkbox.setAttribute('aria-label', `${pageNum}ページを一括出力`);
        checkbox.onchange = () => {
            if (checkbox.checked) state.excludedPages.delete(pageNum);
            else state.excludedPages.add(pageNum);
            syncPageTools();
        };
        pageGrid.append(card);
    }
}

function resetPageTools() {
    state.excludedPages = new Set();
    state.roster = [];
    pageTool('print-roster').checked = false;
    if (rosterDialog.open) rosterDialog.close();
    pageGrid.replaceChildren();
    setPageView(false);
}

function rosterCountWarning(count = state.roster?.length || 0) {
    return count && count !== state.numPages
        ? `PDF ${state.numPages}ページ／名簿 ${count}人。ページ数と人数が一致しません。` : '';
}

function syncPageTools() {
    pageTool('view-pages').disabled = !state.pdfDoc;
    const tile = pageTool('layout-select').value !== 'single';
    pageTool('print-roster-control').hidden = !tile || !state.roster?.length;
    pageTool('output-warning').textContent = tile ? rosterCountWarning() : '';
    const pages = getTargetPageNumbers();
    const framed = pages.filter(n => state.cropBoxes[n - 1]?.w > 0 && state.cropBoxes[n - 1]?.h > 0).length;
    const missing = pages.length - framed;
    pageTool('output-count').textContent = !state.pdfDoc ? '' : state.exportScope === 'current'
        ? (framed ? '出力 1枠' : '枠未設定')
        : `選択 ${pages.length} / ${state.numPages}ページ · 出力 ${framed}枠${missing ? ` · 枠未設定 ${missing}ページ` : ''}`;
    const blocked = !framed || (tile && pageTool('print-roster').checked && Boolean(rosterCountWarning()));
    pageTool('btn-preview').disabled = !framed;
    pageTool('btn-export-pdf').disabled = blocked;
    pageTool('btn-export-jpg').disabled = blocked;
    if (pageList.hidden) return;
    for (const card of pageGrid.children) {
        const n = Number(card.dataset.page);
        const box = state.cropBoxes[n - 1];
        const overlay = card.querySelector('i');
        const person = state.roster[n - 1];
        if (n === state.pageNum) card.setAttribute('aria-current', 'page');
        else card.removeAttribute('aria-current');
        card.querySelector('input').checked = !state.excludedPages.has(n);
        card.querySelector('.page-roster').textContent = person ? person.join('　') : '';
        card.querySelector('.page-frame').textContent = box?.w > 0 && box?.h > 0 ? '枠あり' : '枠未設定';
        overlay.hidden = !(box?.w > 0 && box?.h > 0);
        if (!overlay.hidden) {
            const {width, height} = state.pdfDoc.pageInfo[n - 1];
            const scale = state.pageScale;
            overlay.style.left = `${100 * box.x / (width * scale)}%`;
            overlay.style.top = `${100 * box.y / (height * scale)}%`;
            overlay.style.width = `${100 * box.w / (width * scale)}%`;
            overlay.style.height = `${100 * box.h / (height * scale)}%`;
        }
    }
}

function parseRoster(text) {
    const source = text.replace(/^\uFEFF/, '').trim();
    if (!source) return [];
    const separator = source.split(/\r?\n/, 1)[0].includes('\t') ? '\t' : ',';
    const rows = [];
    let row = [], field = '', quoted = false, closed = false;
    for (let i = 0; i <= source.length; i++) {
        const char = source[i];
        if (quoted) {
            if (char === '"' && source[i + 1] === '"') { field += '"'; i++; }
            else if (char === '"') { quoted = false; closed = true; }
            else if (char === undefined) throw new Error('引用符が閉じていません。');
            else field += char;
        } else if (char === separator || char === '\n' || char === '\r' || char === undefined) {
            row.push(field.trim());
            field = ''; closed = false;
            if (char !== separator) {
                if (row.some(Boolean)) rows.push(row);
                row = [];
                if (char === '\r' && source[i + 1] === '\n') i++;
            }
        } else if (char === '"' && !field && !closed) quoted = true;
        else if (closed || char === '"') throw new Error('引用符の位置を確認してください。');
        else field += char;
    }
    if (/^(番号|出席番号|No\.?|NO\.?)$/.test(rows[0]?.[0]) && /^(氏名|名前)$/.test(rows[0]?.[1])) rows.shift();
    if (rows.some(row => row.length !== 2 || row.some(value => !value || /[\r\n\t]/.test(value)))) {
        throw new Error('各行に番号と氏名を1つずつ入力してください。');
    }
    return rows;
}

let rosterDraft = [];
let rosterFileRevision = 0;
function reviewRoster() {
    const review = pageTool('roster-review');
    const status = pageTool('roster-status');
    review.replaceChildren();
    try {
        rosterDraft = parseRoster(rosterPaste.value);
        status.textContent = rosterCountWarning(rosterDraft.length);
        if (rosterDraft.length) {
            const table = document.createElement('table');
            table.innerHTML = '<thead><tr><th>元ページ</th><th>番号</th><th>氏名</th></tr></thead><tbody></tbody>';
            rosterDraft.forEach(([number, name], i) => {
                const row = table.tBodies[0].insertRow();
                for (const value of [i < state.numPages ? i + 1 : '対応なし', number, name]) {
                    row.insertCell().textContent = value;
                }
            });
            review.append(table);
        }
    } catch (error) {
        rosterDraft = [];
        status.textContent = error.message;
    }
    pageTool('roster-apply').disabled = !rosterDraft.length;
}

pageTool('view-editor').onclick = () => setPageView(false);
pageTool('view-pages').onclick = () => setPageView(true);
pageTool('thumb-size').oninput = event => pageGrid.style.setProperty('--thumb', `${event.target.value}px`);
pageTool('pages-all').onclick = () => { state.excludedPages.clear(); syncPageTools(); };
pageTool('pages-none').onclick = () => {
    state.excludedPages = new Set(Array.from({length: state.numPages}, (_, i) => i + 1));
    syncPageTools();
};
pageTool('layout-select').addEventListener('change', syncPageTools);
pageTool('print-roster').onchange = syncPageTools;
pageTool('roster-open').onclick = () => {
    rosterPaste.value = state.roster.map(row => row.map(value => '"' + value.replaceAll('"', '""') + '"').join('\t')).join('\n');
    reviewRoster();
    rosterDialog.showModal();
};
rosterPaste.oninput = () => { rosterFileRevision++; reviewRoster(); };
rosterDialog.addEventListener('close', () => { rosterFileRevision++; });
pageTool('roster-close').onclick = () => rosterDialog.close();
pageTool('roster-clear').onclick = () => {
    state.roster = [];
    pageTool('print-roster').checked = false;
    rosterDialog.close();
    syncPageTools();
};
pageTool('roster-apply').onclick = () => {
    state.roster = rosterDraft;
    rosterDialog.close();
    syncPageTools();
};
pageTool('roster-file').onchange = async event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    const revision = ++rosterFileRevision;
    try {
        const bytes = await file.arrayBuffer();
        if (!rosterDialog.open || revision !== rosterFileRevision) return;
        try { rosterPaste.value = new TextDecoder('utf-8', {fatal: true}).decode(bytes); }
        catch { rosterPaste.value = new TextDecoder('shift_jis', {fatal: true}).decode(bytes); }
        reviewRoster();
    } catch {
        if (rosterDialog.open && revision === rosterFileRevision) {
            pageTool('roster-status').textContent = 'CSVを読み込めませんでした。';
        }
    }
};
