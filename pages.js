const pageTool = id => document.getElementById(id);
const pageList = pageTool('page-list');
const pageGrid = pageTool('page-grid');
const rosterDialog = pageTool('roster-dialog');
const rosterPaste = pageTool('roster-paste');
const rosterVisibility = {editor: false, list: false};
const narrowRoster = matchMedia('(max-width: 760px)');
let rosterRows;
let rosterCurrentRow;
let listScroll = 0;
let viewRevision = 0;

function rosterView() {
    return pageList.hidden ? 'editor' : 'list';
}

function setRosterVisibility(visible) {
    rosterVisibility[rosterView()] = visible;
    syncRosterPanel();
}

function syncRosterPanel() {
    const roster = state.roster;
    const panel = pageTool('roster-panel');
    const toggle = pageTool('roster-visibility');
    const nav = pageTool('roster-nav');
    const visible = Boolean(roster?.length && rosterVisibility[rosterView()]);
    toggle.hidden = !roster?.length;
    toggle.setAttribute('aria-pressed', String(visible));
    toggle.classList.toggle('active', visible);
    const opening = panel.hidden && visible;
    panel.hidden = !visible;
    pageTool('work-area').classList.toggle('with-roster', visible);
    if (rosterRows !== roster) {
        rosterRows = roster;
        nav.replaceChildren();
        roster?.forEach(([number, name], i) => {
            const pageNum = i + 1;
            const row = document.createElement('div');
            row.className = 'roster-row';
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = `${number}　${name}`;
            button.onclick = () => {
                if (rosterCountWarning() || loading.style.display === 'flex') return;
                const card = pageList.hidden ? null : pageGrid.children[i];
                if (narrowRoster.matches) rosterVisibility[rosterView()] = false;
                state.pageNum = pageNum;
                void renderAndUI();
                if (card) {
                    card.scrollIntoView({block: 'nearest', inline: 'nearest'});
                    if (panel.hidden) card.querySelector('button').focus({preventScroll: true});
                } else if (panel.hidden) {
                    toggle.focus({preventScroll: true});
                }
            };
            const label = document.createElement('label');
            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.setAttribute('aria-label', `${number}　${name}を一括出力`);
            checkbox.onchange = () => setPageIncluded(pageNum, checkbox.checked);
            label.append(checkbox, '出力');
            row.append(button, label);
            nav.append(row);
        });
    }
    const warning = rosterCountWarning();
    const status = pageTool('roster-panel-warning');
    status.textContent = warning;
    status.hidden = !warning;
    const current = !warning ? nav.children[state.pageNum - 1] : null;
    for (const [i, row] of Array.from(nav.children).entries()) {
        const button = row.querySelector('button');
        const checkbox = row.querySelector('input');
        button.disabled = Boolean(warning);
        checkbox.disabled = Boolean(warning);
        checkbox.checked = !warning && !state.excludedPages.has(i + 1);
        if (row === current) button.setAttribute('aria-current', 'page');
        else button.removeAttribute('aria-current');
    }
    if (visible && current && (opening || current !== rosterCurrentRow)) {
        const row = current.getBoundingClientRect();
        const bounds = nav.getBoundingClientRect();
        if (row.top < bounds.top) nav.scrollTop += row.top - bounds.top;
        else if (row.bottom > bounds.bottom) nav.scrollTop += row.bottom - bounds.bottom;
    }
    rosterCurrentRow = current;
}

pageTool('roster-visibility').onclick = () => setRosterVisibility(!rosterVisibility[rosterView()]);
pageTool('roster-panel-close').onclick = () => {
    setRosterVisibility(false);
    pageTool('roster-visibility').focus({preventScroll: true});
};
pageTool('roster-panel').addEventListener('keydown', event => {
    if (event.key === 'Escape') {
        pageTool('roster-panel-close').click();
        event.stopPropagation();
    }
});

let thumbnailObserver;
let cropThumbnails = false;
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
            if (card.dataset.rendered) continue;
            try {
                const page = await doc.getPage(Number(card.dataset.page));
                if (revision !== thumbnailRevision) continue;
                const surface = card.querySelector('canvas');
                const base = page.getViewport({scale: 1});
                const box = cropThumbnails && state.cropBoxes[Number(card.dataset.page) - 1];
                const zoom = state.pageScale;
                const cropped = box?.w > 0 && box?.h > 0;
                const width = cropped ? box.w / zoom : base.width;
                const height = cropped ? box.h / zoom : base.height;
                const pixels = cropThumbnails ? 960 : 480;
                const scale = pixels / Math.max(width, height);
                surface.width = Math.max(1, Math.ceil(width * scale));
                surface.height = Math.max(1, Math.ceil(height * scale));
                const transform = cropped ? [scale, 0, 0, scale, -box.x / zoom * scale, -box.y / zoom * scale] : undefined;
                thumbnailTask = page.render({
                    canvasContext: surface.getContext('2d'),
                    viewport: page.getViewport({scale: cropped ? 1 : scale}),
                    transform
                });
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
    if (!list && !pageList.hidden) listScroll = window.scrollY;
    const revision = ++viewRevision;
    document.documentElement.classList.toggle('restoring-list', list);
    toolbar.classList.toggle('list-mode', list);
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
        observeThumbnails();
    }
    syncPageTools();
    window.scrollTo(0, list ? listScroll : 0);
    if (list) requestAnimationFrame(() => requestAnimationFrame(() => {
        if (revision !== viewRevision) return;
        window.scrollTo(0, listScroll);
        document.documentElement.classList.remove('restoring-list');
    }));
}

function observeThumbnails() {
    thumbnailObserver = new IntersectionObserver(entries => {
        for (const {target, isIntersecting} of entries) {
            if (isIntersecting && !target.dataset.rendered) pendingThumbnails.add(target);
            if (!isIntersecting) pendingThumbnails.delete(target);
        }
        void drawPendingThumbnails();
    }, {rootMargin: '150px'});
    for (const card of pageGrid.children) {
        const box = cropThumbnails && state.cropBoxes[Number(card.dataset.page) - 1];
        const signature = JSON.stringify([cropThumbnails, box, box && state.pageScale]);
        if (card.dataset.thumbnail !== signature) {
            delete card.dataset.rendered;
            card.dataset.thumbnail = signature;
            card.querySelector('.thumbnail-status').textContent = '';
        }
        thumbnailObserver.observe(card);
    }
}

function setThumbnailMode(crop) {
    if (cropThumbnails === crop) return;
    cropThumbnails = crop;
    for (const [id, active] of [['thumb-page', !crop], ['thumb-crop', crop]]) {
        pageTool(id).classList.toggle('active', active);
        pageTool(id).setAttribute('aria-pressed', String(active));
    }
    stopThumbnails();
    observeThumbnails();
    syncPageTools();
}

function setPageIncluded(pageNum, included) {
    if (included) state.excludedPages.delete(pageNum);
    else state.excludedPages.add(pageNum);
    syncPageTools();
}

function buildPageCards() {
    for (let pageNum = 1; pageNum <= state.numPages; pageNum++) {
        const source = getSourcePageInfo(state.pdfDoc, pageNum);
        const card = document.createElement('article');
        card.className = 'page-card';
        card.dataset.page = pageNum;
        card.innerHTML = '<div class="page-card-header"><strong class="page-title"></strong><label><input type="checkbox">出力</label></div><span class="page-source" hidden></span><button type="button"><span class="page-thumb"><canvas aria-hidden="true"></canvas><i hidden></i></span><span class="thumbnail-status"></span></button><span class="page-roster"></span><span class="page-frame"></span>';
        card.querySelector('.page-title').textContent = `${pageNum}ページ`;
        card.querySelector('button').setAttribute('aria-label', `${pageNum}ページを編集`);
        if (state.pdfDoc.sources.length > 1) {
            const sourceLabel = card.querySelector('.page-source');
            sourceLabel.textContent = `${source.name} · ${source.localPageNum}ページ`;
            sourceLabel.hidden = false;
        }
        card.querySelector('button').onclick = () => {
            state.pageNum = pageNum;
            setPageView(false);
            void renderAndUI();
            pageInput.focus({preventScroll: true});
        };
        const checkbox = card.querySelector('input');
        checkbox.setAttribute('aria-label', `${pageNum}ページを一括出力`);
        checkbox.onchange = () => setPageIncluded(pageNum, checkbox.checked);
        pageGrid.append(card);
    }
}

function resetPageTools() {
    state.excludedPages = new Set();
    state.roster = [];
    pageTool('print-roster').checked = false;
    if (rosterDialog.open) rosterDialog.close();
    pageGrid.replaceChildren();
    rosterVisibility.editor = rosterVisibility.list = false;
    setPageView(false);
    listScroll = 0;
}

function rosterCountWarning(count = state.roster?.length || 0) {
    return count && count !== state.numPages
        ? `PDF ${state.numPages}ページ／名簿 ${count}人。ページ数と人数が一致しません。` : '';
}

function syncPageTools() {
    syncRosterPanel();
    pageTool('view-pages').disabled = !state.pdfDoc;
    const tile = pageTool('layout-select').value !== 'single';
    pageTool('print-roster-control').hidden = !tile || !state.roster?.length;
    pageTool('output-warning').textContent = tile ? rosterCountWarning() : '';
    const selected = state.numPages - (state.excludedPages?.size || 0);
    const selectedFrames = state.cropBoxes.filter((box, i) =>
        box?.w > 0 && box?.h > 0 && !state.excludedPages?.has(i + 1)).length;
    pageTool('output-count').textContent = state.pdfDoc
        ? `選択 ${selected} / ${state.numPages}ページ · 出力 ${selectedFrames}枠` : '';
    pageTool('btn-preview').disabled = !state.pdfDoc;
    if (pageList.hidden) return;
    for (const card of pageGrid.children) {
        const n = Number(card.dataset.page);
        const box = state.cropBoxes[n - 1];
        const overlay = card.querySelector('i');
        const person = state.roster[n - 1];
        if (n === state.pageNum) card.setAttribute('aria-current', 'page');
        else card.removeAttribute('aria-current');
        card.querySelector('input').checked = !state.excludedPages.has(n);
        const roster = card.querySelector('.page-roster');
        roster.textContent = person ? person.join('　') : '';
        roster.hidden = !person;
        const hasFrame = box?.w > 0 && box?.h > 0;
        card.querySelector('.page-thumb').style.aspectRatio = cropThumbnails && hasFrame
            ? `${box.w} / ${box.h}` : '';
        const status = card.querySelector('.page-frame');
        status.textContent = hasFrame ? '' : '枠未設定';
        status.hidden = hasFrame;
        overlay.hidden = cropThumbnails || !hasFrame;
        if (!overlay.hidden) {
            const {width, height} = state.pdfDoc.pageInfo[n - 1];
            const zoom = state.pageScale;
            const fittedWidth = Math.min(1, width / height / 0.8);
            const fittedHeight = Math.min(1, height / width * 0.8);
            overlay.style.left = `${100 * ((1 - fittedWidth) / 2 + fittedWidth * box.x / (width * zoom))}%`;
            overlay.style.top = `${100 * ((1 - fittedHeight) / 2 + fittedHeight * box.y / (height * zoom))}%`;
            overlay.style.width = `${100 * fittedWidth * box.w / (width * zoom)}%`;
            overlay.style.height = `${100 * fittedHeight * box.h / (height * zoom)}%`;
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
pageTool('thumb-page').onclick = () => setThumbnailMode(false);
pageTool('thumb-crop').onclick = () => setThumbnailMode(true);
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
    if (!state.roster.length && !narrowRoster.matches) rosterVisibility.editor = true;
    state.roster = rosterDraft;
    rosterVisibility[rosterView()] = true;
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
