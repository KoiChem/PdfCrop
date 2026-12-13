const pageTool = id => document.getElementById(id);
const pageList = pageTool('page-list');
const pageGrid = pageTool('page-grid');
const rosterDialog = pageTool('roster-dialog');
const rosterPaste = pageTool('roster-paste');
const rosterVisibility = {editor: false, list: false};
const rosterDrawer = {editor: false, list: false};
const narrowRoster = matchMedia('(max-width: 760px)');
let rosterRows;
let rosterRowsMapping;
let rosterMappingNeedsReview = false;
let rosterCurrentRow;
let rosterExpanded = false;
let listScroll = 0;
let viewRevision = 0;

function buildRosterMapping(doc, duplex) {
    const personByPage = [];
    const pagesByPerson = [];
    const sources = doc?.sources || [{start: 1, end: doc?.numPages || 0}];
    const pagesPerPerson = duplex ? 2 : 1;
    for (const {start, end} of sources) {
        for (let first = start; first <= end; first += pagesPerPerson) {
            const pages = [];
            for (let page = first; page <= Math.min(end, first + pagesPerPerson - 1); page++) {
                personByPage[page - 1] = pagesByPerson.length;
                pages.push(page);
            }
            pagesByPerson.push(pages);
        }
    }
    return {personByPage, pagesByPerson};
}

function currentRosterMapping() {
    return buildRosterMapping(state.pdfDoc, pageTool('page-sides-select').value === 'duplex');
}

function rosterView() {
    return pageList.hidden ? 'editor' : 'list';
}

function activeRosterVisibility() {
    return narrowRoster.matches ? rosterDrawer : rosterVisibility;
}

function setRosterVisibility(visible) {
    activeRosterVisibility()[rosterView()] = visible;
    syncRosterPanel();
}

// Inspect existing pairs only. Exclusion does not consume or reassign a name.
function rosterReview(mapping, duplex) {
    return mapping.pagesByPerson.map(pages => {
        const included = pages.filter(page => !state.excludedPages.has(page));
        const partial = included.length > 0 && included.length < pages.length;
        const missing = included.some(page => !hasCropFrame(state.cropBoxes[page - 1]));
        return {needsReview: partial || missing, frontOnly: duplex && pages.length === 1};
    });
}

function syncRosterPanel() {
    const roster = state.roster;
    const panel = pageTool('roster-panel');
    const toggle = pageTool('roster-visibility');
    const nav = pageTool('roster-nav');
    const visible = Boolean(roster?.length && activeRosterVisibility()[rosterView()]);
    toggle.hidden = !roster?.length;
    toggle.setAttribute('aria-pressed', String(visible));
    toggle.classList.toggle('active', visible);
    const expand = pageTool('roster-expand');
    const stacked = visible && pageList.hidden && !narrowRoster.matches &&
        Boolean(getComputedStyle(workArea).getPropertyValue('--paper-dock'));
    const opening = (panel.hidden && visible) || panel.classList.contains('stacked') !== stacked;
    panel.classList.toggle('stacked', stacked);
    panel.hidden = !visible;
    pageTool('work-area').classList.toggle('with-roster', visible);
    const mapping = currentRosterMapping();
    const faces = pageTool('page-sides-select').value === 'duplex';
    const mappingKey = faces + ':' + mapping.pagesByPerson.map(pages => pages.length).join(',');
    if (rosterRows !== roster || rosterRowsMapping !== mappingKey) {
        rosterRowsMapping = mappingKey;
        rosterRows = roster;
        nav.replaceChildren();
        mapping.personByPage.forEach((person, i) => {
            if (!roster[person]) return;
            const [number, name] = roster[person];
            const pageNum = i + 1;
            const row = document.createElement('div');
            row.className = 'roster-row';
            row.dataset.page = pageNum;
            const button = document.createElement('button');
            button.type = 'button';
            const side = faces ? (mapping.pagesByPerson[person][0] === pageNum ? '・表面' : '・裏面') : '';
            button.textContent = `${number}　${name}${side}`;
            const reason = document.createElement('span');
            reason.className = 'review-reason';
            button.append(reason);
            button.onclick = event => {
                if (rosterPrintWarning(currentRosterMapping()) || loading.style.display === 'flex') return;
                if (!pageList.hidden && handleRepeatedClick(event, pageNum)) return;
                const card = pageList.hidden ? null : pageGrid.querySelector(`[data-page="${pageNum}"]`);
                if (narrowRoster.matches) rosterDrawer[rosterView()] = false;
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
            checkbox.setAttribute('aria-label', `${number}　${name}${side}を一括出力`);
            checkbox.onchange = () => setPageIncluded(pageNum, checkbox.checked);
            label.append(checkbox, '出力');
            row.append(button, label);
            nav.append(row);
        });
    }
    const warning = rosterPrintWarning(mapping);
    const status = pageTool('roster-panel-warning');
    status.textContent = warning;
    status.hidden = !warning;
    const current = !warning ? nav.querySelector(`[data-page="${state.pageNum}"]`) : null;
    const query = pageTool('roster-search').value.trim().normalize('NFKC').toLowerCase();
    const filter = pageTool('roster-filter').value;
    const reviewing = filter === 'review';
    const review = rosterReview(mapping, faces);
    const shown = new Set();
    const previousFocus = nav.contains(document.activeElement) ? document.activeElement : null;
    for (const row of nav.children) {
        const button = row.querySelector('button');
        const checkbox = row.querySelector('input');
        const num = Number(row.dataset.page);
        const person = mapping.personByPage[num - 1];
        const {needsReview, frontOnly} = review[person];
        const excluded = state.excludedPages.has(num);
        const missing = !hasCropFrame(state.cropBoxes[num - 1]);
        const searchable = reviewing ? roster[person].join('　') : button.firstChild.textContent;
        const matchesName = searchable.normalize('NFKC').toLowerCase().includes(query);
        const matchesFilter = filter === 'all' || (filter === 'missing' && missing) ||
            (filter === 'excluded' && excluded) || (reviewing && needsReview);
        row.hidden = Boolean(warning) || !matchesName || !matchesFilter;
        row.toggleAttribute('data-review-start', reviewing && mapping.pagesByPerson[person][0] === num);
        if (!row.hidden) shown.add(person);
        const reason = button.querySelector('.review-reason');
        const notes = [];
        if (reviewing) notes.push(excluded ? '一括出力の対象外' : missing ? '枠未設定' : '枠あり');
        if (frontOnly) notes.push('原稿に裏面なし');
        reason.textContent = notes.join(' · ');
        reason.hidden = !notes.length;
        reason.toggleAttribute('data-ready', !excluded && !missing);
        button.disabled = Boolean(warning);
        checkbox.disabled = Boolean(warning);
        checkbox.checked = !warning && !excluded;
        if (row === current) button.setAttribute('aria-current', 'page');
        else button.removeAttribute('aria-current');
    }
    // Compact only after filtering. Counts and search always refer to the entire roster.
    const matches = stacked ? [...nav.children].filter(row => !row.hidden) : [];
    expand.hidden = matches.length <= 4;
    expand.setAttribute('aria-expanded', String(rosterExpanded));
    expand.textContent = rosterExpanded ? '一覧を縮める' : '一覧を広げる';
    if (!expand.hidden && !rosterExpanded) {
        const index = Math.max(0, matches.indexOf(current));
        const person = mapping.personByPage[Number(matches[index].dataset.page) - 1];
        const pairStart = matches.findIndex(row => mapping.personByPage[Number(row.dataset.page) - 1] === person);
        const first = Math.min(pairStart, matches.length - 4);
        matches.forEach((row, i) => { row.hidden = i < first || i >= first + 4; });
    }
    const count = pageTool('roster-review-count');
    count.hidden = !reviewing || Boolean(warning);
    if (!count.hidden) {
        const frontOnly = review.filter(item => item.frontOnly).length;
        count.textContent = (query ? '検索結果：' : '') + '要確認 ' + shown.size + '人' +
            (frontOnly ? ' · 全体で裏面なし ' + frontOnly + '人' : '');
    }
    if (visible && previousFocus?.closest('.roster-row')?.hidden) pageTool('roster-filter').focus({preventScroll:true});
    const underPointer = !pageList.hidden && current?.matches(':hover');
    if (visible && current && !current.hidden && (opening || (current !== rosterCurrentRow && !underPointer))) {
        const row = current.getBoundingClientRect();
        const bounds = nav.getBoundingClientRect();
        if (row.top < bounds.top) nav.scrollTop += row.top - bounds.top;
        else if (row.bottom > bounds.bottom) nav.scrollTop += row.bottom - bounds.bottom;
    }
    rosterCurrentRow = current;
    alignListRoster();
}

// Keep the roster at its starting height when scrollIntoView moves the page grid.
// The guide and (when unpinned) toolbar otherwise scroll away on the first click.
function alignListRoster() {
    const panel = pageTool('roster-panel');
    if (pageList.hidden || panel.hidden || narrowRoster.matches) {
        panel.style.removeProperty('--roster-top');
        return;
    }
    const top = Math.ceil(workArea.getBoundingClientRect().top + window.scrollY);
    panel.style.setProperty('--roster-top', Math.min(top, Math.max(10, innerHeight - 250)) + 'px');
}
const listRosterObserver = new ResizeObserver(alignListRoster);
listRosterObserver.observe(toolbar);
listRosterObserver.observe(pageTool('crop-guide'));

pageTool('roster-expand').onclick = () => {
    rosterExpanded = !rosterExpanded;
    rosterCurrentRow = null;
    syncRosterPanel();
};
window.addEventListener('resize', () => {
    if (!pageTool('roster-panel').hidden) syncRosterPanel();
});
pageTool('workspace-layout').addEventListener('change', syncRosterPanel);
pageTool('roster-search').oninput = syncRosterPanel;
pageTool('roster-filter').onchange = syncRosterPanel;
// A roster beside the paper should not turn into an open drawer over it on resize.
narrowRoster.addEventListener('change', event => {
    const hadFocus = pageTool('roster-panel').contains(document.activeElement);
    if (event.matches) rosterDrawer.editor = rosterDrawer.list = false;
    syncRosterPanel();
    if (hadFocus && pageTool('roster-panel').hidden) pageTool('roster-visibility').focus({preventScroll:true});
});
pageTool('roster-visibility').onclick = () => {
    setRosterVisibility(!activeRosterVisibility()[rosterView()]);
    if (narrowRoster.matches && !pageTool('roster-panel').hidden) pageTool('roster-search').focus();
};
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
                const cropped = box?.w > 0 && box?.h > 0;
                const width = cropped ? box.w : base.width;
                const height = cropped ? box.h : base.height;
                const pixels = cropThumbnails ? 960 : 480;
                const scale = pixels / Math.max(width, height);
                surface.width = Math.max(1, Math.ceil(width * scale));
                surface.height = Math.max(1, Math.ceil(height * scale));
                const transform = cropped ? [scale, 0, 0, scale, -box.x * scale, -box.y * scale] : undefined;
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
    pageTool('paper-scroll').hidden = list;
    pageTool('paper-controls').hidden = list;
    pageTool('editor-controls').hidden = list;
    pageTool('range-inspector').hidden = list;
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
    for (const card of pageGrid.querySelectorAll('.page-card')) {
        const box = cropThumbnails && state.cropBoxes[Number(card.dataset.page) - 1];
        const signature = JSON.stringify([cropThumbnails, box]);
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

// Use the browser's click count, not a timer. Scrolling or a filter can put a
// different button under the pointer between clicks, even for a native dblclick.
let firstPageButton;
workArea.addEventListener('click', event => {
    if (event.detail !== 2) firstPageButton = null;
    else if (firstPageButton && !firstPageButton.contains(event.target)) {
        // The second click may now land on a checkbox or Edit rather than a page button.
        firstPageButton = null;
        event.preventDefault();
        event.stopPropagation();
    }
}, true);

function handleRepeatedClick(event, pageNum) {
    const plainClick = event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey &&
        event.pointerType !== 'touch' && !event.sourceCapabilities?.firesTouchEvents;
    if (event.detail <= 1) {
        if (event.detail === 1 && plainClick) firstPageButton = event.currentTarget;
        return false;
    }
    if (event.detail === 2 && plainClick && firstPageButton === event.currentTarget && state.pageNum === pageNum) {
        setPageIncluded(pageNum, state.excludedPages.has(pageNum));
    }
    firstPageButton = null;
    return true;
}

function buildPageCards() {
    for (let pageNum = 1; pageNum <= state.numPages; pageNum++) {
        const source = getSourcePageInfo(state.pdfDoc, pageNum);
        const card = document.createElement('article');
        card.className = 'page-card';
        card.dataset.page = pageNum;
        card.innerHTML = `<div class="page-card-header"><strong class="page-title"></strong><label><input type="checkbox">出力</label></div>
            <span class="page-source" hidden></span>
            <button type="button" class="page-select"><span class="page-thumb"><canvas aria-hidden="true"></canvas><span class="face-mark" aria-hidden="true" hidden></span><i hidden></i></span><span class="thumbnail-status"></span><span class="page-roster"></span></button>
            <div class="page-card-actions"><span class="page-frame"></span><button type="button" class="page-edit">編集</button></div>`;
        card.querySelector('.page-title').textContent = `${pageNum}ページ`;
        const select = card.querySelector('.page-select');
        select.setAttribute('aria-label', `${pageNum}ページを選択`);
        select.onclick = event => {
            if (loading.style.display === 'flex' || handleRepeatedClick(event, pageNum)) return;
            state.pageNum = pageNum;
            void renderAndUI();
        };
        const edit = card.querySelector('.page-edit');
        edit.setAttribute('aria-label', `${pageNum}ページを編集`);
        if (state.pdfDoc.sources.length > 1) {
            const sourceLabel = card.querySelector('.page-source');
            sourceLabel.textContent = `${source.name} · ${source.localPageNum}ページ`;
            sourceLabel.hidden = false;
        }
        edit.onclick = () => {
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
    const duplex = pageTool('page-sides-select').value === 'duplex';
    pageGrid.classList.toggle('duplex-grid', duplex);
    if (duplex) {
        const cards = [...pageGrid.children];
        for (const pages of currentRosterMapping().pagesByPerson) {
            const pair = document.createElement('section');
            pair.className = 'page-pair';
            const heading = document.createElement('h3');
            pair.append(heading);
            for (const [index, pageNum] of pages.entries()) {
                const card = cards[pageNum - 1];
                const face = index === 0 ? '表' : '裏';
                const watermark = card.querySelector('.face-mark');
                watermark.textContent = face;
                watermark.hidden = false;
                card.querySelector('.page-title').append(index === 0 ? '・表面' : '・裏面');
                pair.append(card);
            }
            pageGrid.append(pair);
        }
    }
}

function resetPageTools() {
    state.excludedPages = new Set();
    pageTool('roster-search').value = '';
    pageTool('roster-filter').value = 'all';
    state.roster = [];
    rosterMappingNeedsReview = false;
    pageTool('print-roster').checked = false;
    if (rosterDialog.open) rosterDialog.close();
    pageGrid.replaceChildren();
    rosterVisibility.editor = rosterVisibility.list = false;
    rosterDrawer.editor = rosterDrawer.list = false;
    rosterExpanded = false;
    setPageView(false);
    listScroll = 0;
}

function rosterCountWarning(count = state.roster?.length || 0, mapping = currentRosterMapping()) {
    const expected = mapping.pagesByPerson.length;
    return count && count !== expected
        ? `PDF ${state.numPages}ページ（${expected}人分）／名簿 ${count}人。必要人数と一致しません。` : '';
}

function rosterPrintWarning(mapping) {
    return rosterCountWarning(state.roster.length, mapping) ||
        (rosterMappingNeedsReview ? '原稿の種類が変わりました。ページ一覧で名簿の対応を確認し、「この名簿を使う」を押してください。' : '');
}

let guideVisible = localStorage.getItem('pdfcrop-guide') !== 'off';
function syncCropGuide(selectedFrames) {
    const guide = pageTool('crop-guide');
    const toggle = pageTool('guide-toggle');
    const text = pageTool('crop-guide-text');
    const next = pageTool('crop-guide-next');
    guide.hidden = !state.pdfDoc || !guideVisible;
    toggle.setAttribute('aria-pressed', String(guideVisible));
    if (guide.hidden) return;
    const missing = getTargetPageNumbers().filter(page => !hasCropFrame(state.cropBoxes[page - 1]));
    const current = state.exportScope === 'current';
    guide.toggleAttribute('data-warning', missing.length > 0 && state.cropBoxes.some(Boolean));
    if (!state.cropBoxes.some(Boolean)) {
        text.textContent = '原稿をドラッグして、切り取る範囲を囲みます。';
        next.hidden = true;
        return;
    }
    text.textContent = current ? `元の${state.pageNum}ページのみ · ${missing.length ? '枠未設定' : '1枠'}` :
        missing.length ? `出力対象のうち枠未設定 ${missing.length}ページ` : `一括出力 ${selectedFrames}枠`;
    next.hidden = current ? Boolean(missing.length) : !missing.length && !selectedFrames;
    next.textContent = missing.length ? '未設定ページへ' : '出力確認へ';
    next.onclick = missing.length ? () => {
        state.pageNum = missing.find(page => page > state.pageNum) ?? missing[0];
        setPageView(false);
        void renderAndUI();
        pageInput.focus({preventScroll:true});
    } : () => pageTool('btn-preview').click();
}

pageTool('guide-toggle').onclick = () => {
    guideVisible = !guideVisible;
    localStorage.setItem('pdfcrop-guide', guideVisible ? 'on' : 'off');
    syncPageTools();
};

function syncPageTools() {
    updateCopyButtonLabels();
    syncRosterPanel();
    pageTool('view-pages').disabled = !state.pdfDoc;
    const tile = pageTool('layout-select').value !== 'single';
    pageTool('print-roster-control').hidden = !tile || !state.roster?.length;
    const mapping = currentRosterMapping();
    const warning = rosterPrintWarning(mapping);
    const selected = state.numPages - (state.excludedPages?.size || 0);
    const selectedFrames = state.cropBoxes.filter((box, i) =>
        hasCropFrame(box) && !state.excludedPages?.has(i + 1)).length;
    pageTool('output-count').textContent = state.pdfDoc
        ? `一括出力：選択 ${selected} / ${state.numPages}ページ · ${selectedFrames}枠` : '';
    pageTool('btn-preview').disabled = !state.pdfDoc;
    syncCropGuide(selectedFrames);
    if (pageList.hidden) return;
    for (const [i, pair] of [...pageGrid.querySelectorAll('.page-pair')].entries()) {
        const pages = mapping.pagesByPerson[i];
        const person = !warning && state.roster[i];
        const selected = pages.filter(page => !state.excludedPages.has(page)).length;
        const name = person ? person.join('　') : state.roster.length ? '対応未確認' : `${i + 1}人目`;
        pair.querySelector('h3').textContent = `${name} · ${selected}/${pages.length}ページ選択`;
    }
    for (const card of pageGrid.querySelectorAll('.page-card')) {
        const n = Number(card.dataset.page);
        const box = state.cropBoxes[n - 1];
        const overlay = card.querySelector('i');
        const person = !warning && state.roster[mapping.personByPage[n - 1]];
        if (n === state.pageNum) card.setAttribute('aria-current', 'page');
        else card.removeAttribute('aria-current');
        const included = !state.excludedPages.has(n);
        card.querySelector('input').checked = included;
        const roster = card.querySelector('.page-roster');
        roster.textContent = person ? person.join('　') : '';
        roster.hidden = !person || card.parentElement.classList.contains('page-pair');
        const hasFrame = box?.w > 0 && box?.h > 0;
        card.querySelector('.page-thumb').style.aspectRatio = cropThumbnails && hasFrame
            ? `${box.w} / ${box.h}` : '';
        const status = card.querySelector('.page-frame');
        status.textContent = included ? (hasFrame ? '' : '枠未設定')
            : (hasFrame ? '一括出力の対象外' : '一括出力の対象外 · 枠未設定');
        status.hidden = included && hasFrame;
        overlay.hidden = cropThumbnails || !hasFrame;
        if (!overlay.hidden) {
            const {width, height} = state.pdfDoc.pageInfo[n - 1];
            const fittedWidth = Math.min(1, width / height / 0.8);
            const fittedHeight = Math.min(1, height / width * 0.8);
            overlay.style.left = `${100 * ((1 - fittedWidth) / 2 + fittedWidth * box.x / width)}%`;
            overlay.style.top = `${100 * ((1 - fittedHeight) / 2 + fittedHeight * box.y / height)}%`;
            overlay.style.width = `${100 * fittedWidth * box.w / width}%`;
            overlay.style.height = `${100 * fittedHeight * box.h / height}%`;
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
        const mapping = currentRosterMapping();
        status.textContent = rosterCountWarning(rosterDraft.length, mapping) ||
            (rosterDraft.length ? `名簿 ${rosterDraft.length}人 · 件数一致` : '');
        if (pageTool('page-sides-select').value === 'duplex') {
            const note = document.createElement('p');
            note.textContent = '表面と裏面が交互に並ぶPDFを使ってください。白紙の自動除去などでページが抜けると、人数が合っていても氏名がずれます。';
            review.append(note);
            for (const source of state.pdfDoc?.sources || []) {
                const order = document.createElement('div');
                const first = mapping.personByPage[source.start - 1] + 1;
                const last = mapping.personByPage[source.end - 1] + 1;
                const odd = (source.end - source.start + 1) % 2;
                order.textContent = `${source.name} · 名簿 ${first}〜${last}行${odd ? ' · 最終ページに対応する裏面がありません' : ''}`;
                review.append(order);
            }
        }
        if (rosterDraft.length) {
            const table = document.createElement('table');
            table.innerHTML = '<thead><tr><th>元ページ</th><th>番号</th><th>氏名</th></tr></thead><tbody></tbody>';
            rosterDraft.forEach(([number, name], i) => {
                const row = table.tBodies[0].insertRow();
                for (const value of [mapping.pagesByPerson[i]?.join('・') || '対応なし', number, name]) {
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
pageTool('page-sides-select').addEventListener('change', () => {
    rosterMappingNeedsReview = Boolean(state.roster.length);
    stopThumbnails();
    pageGrid.replaceChildren();
    if (!pageList.hidden) {
        buildPageCards();
        observeThumbnails();
    }
    updateOverlay();
    syncPageTools();
});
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
    rosterMappingNeedsReview = false;
    pageTool('print-roster').checked = false;
    rosterDialog.close();
    syncPageTools();
};
pageTool('roster-apply').onclick = () => {
    if (!state.roster.length && !narrowRoster.matches) rosterVisibility.editor = true;
    state.roster = rosterDraft;
    rosterMappingNeedsReview = false;
    activeRosterVisibility()[rosterView()] = true;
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
