const outputPreview = {
    dialog:document.getElementById('output-preview-dialog'),
    canvas:document.getElementById('preview-canvas'),
    stage:document.getElementById('preview-stage'),
    status:document.getElementById('preview-status'),
    select:document.getElementById('preview-layout-select'),
    plan:null, pageIndex:0, revision:0, error:false, cache:new Map(),
    returnTarget:null, refreshTarget:null
};

const previewOverview = document.getElementById('preview-overview');
const previewDisplay = document.getElementById('preview-display');
const spread = document.getElementById('preview-spread');
const primary = document.getElementById('preview-primary');
const secondary = document.getElementById('preview-secondary');
const companionCanvas = document.getElementById('preview-secondary-canvas');
const stream = document.getElementById('preview-stream');
let overviewObserver;
let overviewPlan;
let overviewVisible = false;
let sourceFrame;
let streamObserver;
const previewTasks = new Map();

function setOutputOverview(visible) {
    overviewVisible = visible;
    previewOverview.hidden = !visible;
    outputPreview.stage.hidden = visible;
    if (visible) previewDisplay.value = 'list';
    else if (previewDisplay.value === 'list') previewDisplay.value = 'auto';
    if (!visible) buildOutputOverview(null);
}

function currentDisplay() {
    const p = outputPreview;
    const requested = previewDisplay.value;
    if (requested === 'list') return 'list';
    if (requested === 'single' || requested === 'stream') return requested;
    if (p.plan.pageCount === 1) return 'single';
    // Estimate the width of each fitted sheet, not the physical monitor orientation.
    const [width, height] = p.plan.pageSize;
    const fit = Math.min((p.stage.clientWidth - 42) / 2, (p.stage.clientHeight - 40) * width / height);
    const narrow = p.stage.clientWidth < 1000 || p.dialog.clientWidth < p.dialog.clientHeight;
    if (requested === 'auto' && narrow) return 'stream';
    return fit >= 275 ? 'pair' : 'stream';
}

function fitPreviewSheets() {
    const p = outputPreview;
    const [width, height] = p.plan.pageSize;
    const continuous = p.stage.dataset.display === 'stream';
    const two = !secondary.hidden;
    const available = p.stage.clientWidth - 24;
    // Preserve the visible page and fractional position when the width changes
    // without a mode change. Pixel offsets alone drift many pages in long batches.
    const stride = () => stream.children[1].getBoundingClientRect().top - stream.children[0].getBoundingClientRect().top;
    const anchor = continuous && stream.children.length > 1 ? p.stage.scrollTop / stride() : null;
    const fitted = Math.min(two ? (available - 18) / 2 : available, (p.stage.clientHeight - 40) * width / height);
    // Continuous sheets can extend below the viewport. Bound unusually tall, thin crops.
    const size = continuous ? Math.min(available, 1160, 2000 * width / height) : fitted;
    p.stage.style.setProperty('--sheet-width', Math.max(1, Math.floor(size)) + 'px');
    p.stage.style.setProperty('--sheet-ratio', width + ' / ' + height);
    if (anchor !== null) p.stage.scrollTop = anchor * stride();
    positionPreviewSelection();
}

function setPreviewDisplay(value) {
    const p = outputPreview;
    previewDisplay.value = value;
    setOutputOverview(value === 'list');
    if (p.plan) return showOutputPreviewPage(p.pageIndex, sourceFrame?.pageNum);
}
previewDisplay.onchange = () => { void setPreviewDisplay(previewDisplay.value); };

function buildOutputOverview(plan) {
    if (overviewPlan === plan) return;
    overviewObserver?.disconnect();
    overviewPlan = plan;
    previewOverview.replaceChildren();
    if (!plan) return;
    overviewObserver = new IntersectionObserver(entries => {
        for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            overviewObserver.unobserve(entry.target);
            void drawOverviewPage(plan, entry.target);
        }
    }, {root: previewOverview});
    for (let index = 0; index < plan.pageCount; index++) {
        const button = document.createElement('button');
        const canvas = document.createElement('canvas');
        const scale = 230 / Math.max(...plan.pageSize);
        canvas.width = Math.max(1, Math.round(plan.pageSize[0] * scale));
        canvas.height = Math.max(1, Math.round(plan.pageSize[1] * scale));
        canvas.setAttribute('aria-hidden', 'true');
        button.dataset.outputPage = index;
        button.append(canvas, `出力ページ ${index + 1}`);
        button.onclick = () => {
            setOutputOverview(false);
            void showOutputPreviewPage(index, index === outputPreview.pageIndex ? sourceFrame?.pageNum : undefined);
            outputPreview.stage.focus({preventScroll:true});
        };
        previewOverview.append(button);
        overviewObserver.observe(button);
    }
}

async function drawOverviewPage(plan, button) {
    const canvas = button.querySelector('canvas');
    const context = canvas.getContext('2d');
    const sx = canvas.width / plan.pageSize[0], sy = canvas.height / plan.pageSize[1];
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    try {
        for (const frame of outputPageFrames(plan, Number(button.dataset.outputPage))) {
            if (overviewPlan !== plan) return;
            const image = await renderCropCanvas(plan.pdfDoc, frame, Math.max(sx, sy));
            if (overviewPlan === plan) {
                context.drawImage(image, frame.x * sx, frame.y * sy, frame.drawWidth * sx, frame.drawHeight * sy);
                paintRosterLabel(context, frame, sx, sy);
            }
            image.width = 0;
            image.height = 0;
        }
    } catch (error) {
        if (overviewPlan === plan) button.append('（画像を表示できません）');
    }
}

const previewSourceSelect = document.getElementById('preview-source-select');
const previewSourceChoice = document.getElementById('preview-source-choice');
previewSourceSelect.onchange = () => {
    sourceFrame = outputPageFrames(outputPreview.plan, outputPreview.pageIndex)
        .find(frame => frame.pageNum === Number(previewSourceSelect.value));
    updateSourceEdit();
};

// Selection is a UI overlay only; the output images never receive its outline.
function positionPreviewSelection() {
    const {canvas, plan} = outputPreview;
    const mark = document.getElementById('preview-selection');
    mark.hidden = overviewVisible || !sourceFrame || !plan;
    if (mark.hidden) return;
    const sx = canvas.clientWidth / plan.pageSize[0], sy = canvas.clientHeight / plan.pageSize[1];
    mark.style.left = (canvas.offsetLeft + sourceFrame.x * sx) + 'px';
    mark.style.top = (canvas.offsetTop + sourceFrame.y * sy) + 'px';
    mark.style.width = sourceFrame.drawWidth * sx + 'px';
    mark.style.height = sourceFrame.drawHeight * sy + 'px';
}
const previewResize = new ResizeObserver(() => {
    const p = outputPreview;
    if (!p.plan || !p.dialog.open || overviewVisible) return;
    if (currentDisplay() !== p.stage.dataset.display) {
        void showOutputPreviewPage(p.pageIndex, sourceFrame?.pageNum);
    } else {
        fitPreviewSheets();
    }
});
previewResize.observe(outputPreview.stage);
previewResize.observe(outputPreview.dialog);

function updateSourceEdit() {
    positionPreviewSelection();
    const button = document.getElementById('preview-edit-source');
    button.hidden = overviewVisible || !sourceFrame;
    if (!previewSourceChoice.hidden) previewSourceSelect.value = sourceFrame ? String(sourceFrame.pageNum) : '';
    if (sourceFrame) button.textContent = `元の${sourceFrame.pageNum}ページを編集`;
}

outputPreview.stage.addEventListener('click', event => {
    const p = outputPreview, plan = p.plan;
    const canvas = event.target.closest('canvas');
    if (!plan || !canvas) return;
    const index = canvas === p.canvas ? p.pageIndex : Number(canvas.closest('[data-output-page]').dataset.outputPage);
    const rect = canvas.getBoundingClientRect();
    const x = (event.clientX - rect.left) * plan.pageSize[0] / rect.width;
    const y = (event.clientY - rect.top) * plan.pageSize[1] / rect.height;
    const selected = outputPageFrames(plan, index).find(frame =>
        x >= frame.x && x <= frame.x + frame.drawWidth && y >= frame.y && y <= frame.y + frame.drawHeight);
    if (index !== p.pageIndex) {
        void showOutputPreviewPage(index, selected?.pageNum, p.stage.scrollTop);
    } else {
        sourceFrame = selected;
        updateSourceEdit();
    }
}, {capture:true});
function editPreviewSource(pageNum) {
    // One crop per global source page. Page numbers are stable inside the same batch,
    // including for same-named PDFs and when an earlier page is excluded.
    outputPreview.returnTarget = {pdfDoc:state.pdfDoc, pageNum, display:previewDisplay.value};
    state.pageNum = pageNum;
    outputPreview.closeFocus = pageInput;
    outputPreview.dialog.close();
    setPageView(false);
    void renderAndUI();
}
document.getElementById('preview-edit-source').onclick = () => {
    if (sourceFrame) editPreviewSource(sourceFrame.pageNum);
};

function showOutputCheck(settings, plan) {
    const count = settings.frames.length, targets = count + settings.unframed;
    const scope = settings.scope === 'current'
        ? `元の${settings.sourcePage}ページのみ${settings.sourceExcluded ? '（一括では除外）' : ''}`
        : `一括出力 · 対象 ${targets} / ${settings.totalPages}ページ · 除外 ${settings.totalPages - targets}ページ`;
    const layout = Array.from(outputPreview.select.options).find(option => option.value === settings.layout).textContent;
    const scale = !plan ? '' : plan.scale === 1 ? ' · 原寸100%' : ` · 縮小${(plan.scale * 100).toFixed(1)}%`;
    const narrow = plan?.narrowLabelCount ? ` · 番号が収まらない枠 ${plan.narrowLabelCount}件` : '';
    document.getElementById('preview-summary').textContent =
        `${scope} ｜ ${count}枠 → 出力 ${plan?.pageCount ?? 0}ページ · ${layout}${scale}${narrow}`;
    const warning = document.getElementById('output-warning');
    const advisory = settings.rosterAdvisory;
    warning.textContent = settings.rosterWarning ? '保存できません。' + settings.rosterWarning :
        advisory ? '番号・氏名は印字しません。' + advisory : '';
    const missing = document.getElementById('preview-unframed');
    const fix = document.getElementById('preview-fix-missing');
    missing.hidden = fix.hidden = !settings.unframed;
    missing.textContent = settings.unframed ? `枠未設定の${settings.unframed}ページは保存されません。` : '';
    const first = settings.missingPages[0];
    fix.textContent = first ? `元の${first}ページで枠を設定` : '';
    fix.onclick = first ? () => editPreviewSource(first) : null;
}

function restorePreviewSource(settings, plan, target) {
    const p = outputPreview;
    p.returnTarget = p.refreshTarget = null;
    if (!target || target.pdfDoc !== settings.pdfDoc) return;
    const index = plan?.frames.findIndex(frame => frame.pageNum === target.pageNum) ?? -1;
    if (index >= 0) {
        p.pageIndex = Math.floor(index / plan.perPage);
        if (target.display) setOutputOverview(false);
        return target.pageNum;
    }
    const reason = settings.missingPages.includes(target.pageNum) ? '枠が未設定' :
        settings.scope === 'current' ? '今回の出力対象外' : '一括出力から除外';
    const message = document.getElementById('preview-return');
    message.textContent = `元の${target.pageNum}ページは${reason}のため、出力には含まれません。`;
    message.hidden = false;
    p.pageIndex = 0;
    setOutputOverview(true);
}

function stopOutputPreviewRender() {
    outputPreview.revision++;
    for (const task of previewTasks.values()) task.cancel();
    previewTasks.clear();
    streamObserver?.disconnect();
    if (primary.parentElement !== spread) spread.prepend(primary);
    for (const canvas of stream.querySelectorAll('canvas')) canvas.width = canvas.height = 0;
    stream.replaceChildren();
    delete outputPreview.canvas.dataset.rendered;
    delete companionCanvas.dataset.rendered;
    companionCanvas.width = companionCanvas.height = 0;
    primary.hidden = secondary.hidden = true;
}

function clearOutputPreviewCache() {
    for (const canvas of outputPreview.cache.values()) { canvas.width=0; canvas.height=0; }
    outputPreview.cache.clear();
}

function updateOutputPreviewControls() {
    const p=outputPreview, plan=p.plan;
    const lastControl = document.activeElement;
    document.getElementById('preview-prev').disabled=!plan || p.pageIndex===0;
    document.getElementById('preview-next').disabled=!plan || p.pageIndex>=plan.pageCount-1;
    if (plan && lastControl?.disabled && ['preview-prev','preview-next'].includes(lastControl.id)) {
        const other = lastControl.id === 'preview-next' ? 'preview-prev' : 'preview-next';
        document.getElementById(other).focus({preventScroll:true});
    }
    document.getElementById('preview-pagination').textContent=plan ? `${p.pageIndex+1} / ${plan.pageCount}` : '0 / 0';
    document.getElementById('preview-save-pdf').disabled=!plan || p.error || Boolean(plan?.rosterWarning);
    document.getElementById('preview-filenames').textContent =
        plan ? `${outputFilename(plan, 'pdf')} ／ ${outputFilename(plan, 'jpg')}${plan.pageCount > 1 ? ` ほか${plan.pageCount - 1}枚` : ''}` : '';
    document.getElementById('preview-jpg-unavailable').hidden = Boolean(window.showDirectoryPicker);
    document.getElementById('preview-save-jpg').disabled=!plan || p.error || Boolean(plan?.rosterWarning) || !window.showDirectoryPicker;
}

async function openOutputPreview(workspaceView = false) {
    if (!state.pdfDoc) return;
    const p=outputPreview;
    stopOutputPreviewRender(); clearOutputPreviewCache();
    p.plan=null; p.pageIndex=0; p.error=false; p.refreshTarget=null;
    previewDisplay.value = workspaceView ? p.returnTarget?.display ?? 'auto' : 'single';
    setOutputOverview(previewDisplay.value === 'list');
    p.select.value=document.getElementById('layout-select').value;
    p.dialog.toggleAttribute('data-workspace', workspaceView);
    const nav = document.getElementById('preview-navigation');
    nav.hidden = !workspaceView;
    document.getElementById('preview-title').hidden = workspaceView;
    p.dialog.setAttribute('aria-labelledby', workspaceView ? 'preview-current-tab' : 'preview-title');
    p.closeFocus = document.activeElement.id === 'crop-guide-next' ? document.activeElement : document.getElementById('btn-preview');
    p.dialog.showModal();
    return refreshOutputPreview();
}

async function refreshOutputPreview() {
    const p=outputPreview;
    stopOutputPreviewRender();
    const revision=p.revision;
    // Multiple setting changes can overlap while a plan is rebuilding. Keep the
    // chosen source until the winning revision resolves, not just the old sheet.
    if (sourceFrame && p.plan) {
        p.refreshTarget = {pdfDoc:p.plan.pdfDoc, pageNum:sourceFrame.pageNum, scope:p.plan.scope};
    }
    if (p.refreshTarget?.scope !== state.exportScope) p.refreshTarget = null;
    const target = p.returnTarget || p.refreshTarget;
    sourceFrame = null;
    previewSourceChoice.hidden = true;
    updateSourceEdit();
    document.getElementById('preview-summary').textContent = '';
    document.getElementById('output-warning').textContent = '';
    document.getElementById('preview-return').hidden = true;
    document.getElementById('preview-unframed').hidden = true;
    document.getElementById('preview-fix-missing').hidden = true;
    const roster = document.getElementById('preview-roster');
    roster.checked = document.getElementById('print-roster').checked;
    document.getElementById('preview-roster-control').hidden = p.select.value === 'single' || !state.roster?.length;
    document.getElementById('roster-width-control').hidden =
        p.select.value === 'single' || !state.roster?.length || !roster.checked;
    p.error=false; p.stage.setAttribute('aria-busy','true'); p.status.textContent='配置を計算中…';
    p.plan=null; p.pairStart=undefined; buildOutputOverview(null); updateOutputPreviewControls();
    try {
        const settings=captureOutputSettings();
        if (!settings.rosterWarning && settings.layout !== 'single' && state.roster?.length && !roster.checked) {
            settings.rosterAdvisory = rosterPrintWarning(currentRosterMapping());
        }
        if (!settings.frames.length) {
            p.canvas.width=0; p.canvas.height=0;
            p.stage.setAttribute('aria-busy','false');
            showOutputCheck(settings, null);
            restorePreviewSource(settings, null, target);
            p.status.textContent = settings.unframed ? '出力できる切り出し枠がありません。' :
                '出力対象がありません。「ページ・名簿」でページを選択してください。';
            return;
        }
        const plan=await buildOutputPlan(settings);
        if (revision!==p.revision || !p.dialog.open) return;
        plan.prefix=prefixInput.value || 'crop';
        p.plan=plan;
        showOutputCheck(settings, plan);
        const selected = restorePreviewSource(settings, plan, target);
        await showOutputPreviewPage(p.pageIndex, selected);
    } catch (error) {
        if (revision!==p.revision || !p.dialog.open) return;
        failOutputPreview(error);
    }
}

function failOutputPreview(error) {
    console.error(error);
    const p=outputPreview;
    p.error=true; p.stage.setAttribute('aria-busy','false');
    p.status.textContent='プレビューを表示できません。閉じて開き直してください。';
    updateOutputPreviewControls();
}

// Render one page into its own surface. A cancelled stream slot cannot paint
// again, even if it becomes visible in a later revision of the same document.
async function drawPreviewSheet(canvas, index, current) {
    const p = outputPreview, plan = p.plan;
    const resolution = p.dialog.hasAttribute('data-workspace') ? 1280 : 800;
    const scale = resolution / Math.max(...plan.pageSize);
    canvas.width = Math.max(1, Math.round(plan.pageSize[0] * scale));
    canvas.height = Math.max(1, Math.round(plan.pageSize[1] * scale));
    const context = canvas.getContext('2d'), sx = canvas.width / plan.pageSize[0], sy = canvas.height / plan.pageSize[1];
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    const frames = outputPageFrames(plan, index);
    context.strokeStyle = '#d1d5db';
    for (const f of frames) context.strokeRect(f.x*sx+.5, f.y*sy+.5, f.drawWidth*sx-1, f.drawHeight*sy-1);
    await new Promise(requestAnimationFrame);
    for (const frame of frames) {
        if (!current()) return;
        const key = JSON.stringify([frame.pageNum, frame.box, frame.width, frame.height]);
        let image = p.cache.get(key);
        if (!image) {
            let task;
            try {
                image = await renderCropCanvas(plan.pdfDoc, frame, Math.min(resolution / 800, resolution / Math.max(frame.width, frame.height)), t => {
                    task = t;
                    if (current()) previewTasks.set(canvas, t);
                    else t.cancel();
                });
            } finally {
                if (previewTasks.get(canvas) === task) previewTasks.delete(canvas);
            }
            if (!current()) { image.width = image.height = 0; return; }
            p.cache.set(key, image);
            // Keep roughly the same upper pixel budget in large and compact views.
            if (p.cache.size > (resolution === 800 ? 32 : 12)) {
                const first = p.cache.keys().next().value, old = p.cache.get(first);
                old.width = old.height = 0;
                p.cache.delete(first);
            }
        }
        context.drawImage(image, frame.x*sx, frame.y*sy, frame.drawWidth*sx, frame.drawHeight*sy);
        paintRosterLabel(context, frame, sx, sy);
    }
    canvas.dataset.rendered = 'true';
}

function setupStream(plan, current, scrollTop) {
    const p = outputPreview;
    // Reserve every page's exact geometry, but render only the nearby pages.
    // The active page always owns the main canvas and the UI-only selection.
    const pending = new Set();
    let draining = false;
    async function drain() {
        if (draining) return;
        draining = true;
        try {
            for (const slot of pending) {
                pending.delete(slot);
                if (!current()) return;
                const canvas = document.createElement('canvas');
                const index = Number(slot.dataset.outputPage);
                canvas.setAttribute('aria-label', '出力 ' + (index + 1) + 'ページ');
                slot.append(canvas);
                const live = () => current() && canvas.parentElement === slot;
                try {
                    await drawPreviewSheet(canvas, index, live);
                } catch (error) {
                    if (live()) failOutputPreview(error);
                }
            }
        } finally { draining = false; }
    }
    streamObserver = new IntersectionObserver(entries => {
        if (!current()) return;
        for (const entry of entries) {
            const slot = entry.target, canvas = slot.firstElementChild;
            if (entry.isIntersecting) {
                if (!canvas) pending.add(slot);
            } else {
                pending.delete(slot);
                if (canvas) {
                    previewTasks.get(canvas)?.cancel();
                    canvas.remove();
                    canvas.width = canvas.height = 0;
                }
            }
        }
        void drain();
    }, {root:p.stage, rootMargin:'180px 0px'});
    for (let i = 0; i < plan.pageCount; i++) {
        const slot = document.createElement('div');
        slot.dataset.outputPage = i;
        slot.dataset.caption = '出力 ' + (i + 1) + 'ページ';
        slot.className = 'preview-slot';
        stream.append(slot);
        if (i === p.pageIndex) slot.append(primary);
        else streamObserver.observe(slot);
    }
    const slot = stream.children[p.pageIndex];
    p.stage.scrollTop = scrollTop ?? (slot.offsetTop - 29);
}

function arrangePreview(plan, mode, current, scrollTop) {
    const p = outputPreview;
    p.stage.dataset.display = mode;
    const label = {pair:'2ページ横並び', single:'1ページ', stream:'縦に連続', list:'一覧'}[mode];
    previewDisplay.options[0].textContent = previewDisplay.value === 'auto' ? '自動（' + label + '）' : '自動';
    const pair = previewDisplay.querySelector('[value="pair"]');
    pair.textContent = previewDisplay.value === 'pair' && mode !== 'pair' ? '2ページ（現在は' + label + '）' : '2ページ横並び';
    primary.hidden = mode === 'list';
    p.stage.tabIndex = mode === 'stream' ? 0 : -1;
    // The final odd sheet shares a spread with the previous one. Activating
    // either member of an existing spread must not reorder the comparison.
    if (mode === 'pair' && p.pageIndex !== p.pairStart && p.pageIndex !== p.pairStart + 1) {
        p.pairStart = Math.min(p.pageIndex - p.pageIndex % 2, plan.pageCount - 2);
    }
    const other = p.pageIndex === p.pairStart ? p.pageIndex + 1 : p.pairStart;
    secondary.hidden = mode !== 'pair';
    spread.hidden = mode === 'stream';
    stream.hidden = mode !== 'stream';
    if (mode === 'list') {
        buildOutputOverview(plan);
        previewOverview.querySelector('[aria-current]')?.removeAttribute('aria-current');
        const active = previewOverview.children[p.pageIndex];
        active.setAttribute('aria-current', 'page');
        active.scrollIntoView({block:'nearest'});
        return;
    }
    primary.dataset.caption = '出力 ' + (p.pageIndex + 1) + 'ページ';
    p.canvas.setAttribute('aria-label', primary.dataset.caption);
    fitPreviewSheets();
    if (mode === 'stream') {
        setupStream(plan, current, scrollTop);
    } else {
        p.stage.scrollTop = 0;
        if (!secondary.hidden) {
            secondary.dataset.outputPage = other;
            secondary.dataset.caption = '出力 ' + (other + 1) + 'ページ';
            companionCanvas.setAttribute('aria-label', secondary.dataset.caption);
            secondary.style.order = other < p.pageIndex ? -1 : 1;
        }
    }
}

async function showOutputPreviewPage(index, selectedPage, scrollTop) {
    const p = outputPreview, plan = p.plan;
    if (!plan || !p.dialog.open) return;
    stopOutputPreviewRender();
    const revision = p.revision;
    const current = () => revision === p.revision && p.dialog.open;
    p.pageIndex = Math.max(0, Math.min(index, plan.pageCount - 1));
    const visibleFrames = outputPageFrames(plan, p.pageIndex);
    previewSourceChoice.hidden = overviewVisible || visibleFrames.length < 2;
    previewSourceSelect.replaceChildren();
    if (!previewSourceChoice.hidden) {
        previewSourceSelect.append(new Option('選択する', ''));
        for (const frame of visibleFrames) previewSourceSelect.append(new Option(frame.pageNum + 'ページ', frame.pageNum));
    }
    sourceFrame = visibleFrames.length === 1 ? visibleFrames[0] : visibleFrames.find(frame => frame.pageNum === selectedPage);
    p.error = false;
    updateOutputPreviewControls();
    updateSourceEdit();
    const mode = currentDisplay();
    arrangePreview(plan, mode, current, scrollTop);
    positionPreviewSelection();
    if (overviewVisible) {
        p.stage.setAttribute('aria-busy','false');
        p.status.textContent = '';
        return;
    }
    p.stage.setAttribute('aria-busy','true');
    p.status.textContent = '画像を表示中…';
    try {
        await drawPreviewSheet(p.canvas, p.pageIndex, current);
        if (current() && !secondary.hidden) await drawPreviewSheet(companionCanvas, Number(secondary.dataset.outputPage), current);
        if (current() && !p.error) {
            p.stage.setAttribute('aria-busy','false');
            p.status.textContent = '';
            updateOutputPreviewControls();
        }
    } catch (error) {
        if (current() && error.name !== 'RenderingCancelledException') failOutputPreview(error);
    }
}

document.getElementById('btn-preview').addEventListener('click',()=>{ void openOutputPreview(true); });
for (const [id, list] of [['preview-to-editor', false], ['preview-to-pages', true]]) {
    document.getElementById(id).onclick = () => {
        outputPreview.closeFocus = document.getElementById(list ? 'view-pages' : 'view-editor');
        outputPreview.dialog.close();
        setPageView(list);
        if (!list) void renderAndUI();
    };
}
document.getElementById('preview-close').addEventListener('click',()=>outputPreview.dialog.close());
document.getElementById('preview-prev').addEventListener('click',()=>{ void showOutputPreviewPage(outputPreview.pageIndex-1); });
document.getElementById('preview-next').addEventListener('click',()=>{ void showOutputPreviewPage(outputPreview.pageIndex+1); });
document.getElementById('roster-width').addEventListener('change', () => { void refreshOutputPreview(); });
document.getElementById('preview-roster').addEventListener('change', event => {
    document.getElementById('print-roster').checked = event.target.checked;
    syncPageTools();
    void refreshOutputPreview();
});
for (const id of ['btn-scope-all', 'btn-scope-current']) {
    document.getElementById(id).addEventListener('click', () => {
        if (outputPreview.dialog.open) void refreshOutputPreview();
    });
}
prefixInput.addEventListener('input', () => {
    if (outputPreview.plan) outputPreview.plan.prefix=prefixInput.value || 'crop';
    updateOutputPreviewControls();
});
outputPreview.select.addEventListener('change',()=>{
    document.getElementById('layout-select').value=outputPreview.select.value;
    syncPageTools();
    void refreshOutputPreview();
});
outputPreview.dialog.addEventListener('close',()=>{
    if (outputPreview.dialog.open) return; // A newer preview has already taken over.
    outputPreview.refreshTarget = null;
    sourceFrame = null;
    previewSourceChoice.hidden = true;
    updateSourceEdit();
    stopOutputPreviewRender(); clearOutputPreviewCache();
    buildOutputOverview(null);
    setOutputOverview(false);
    outputPreview.plan=null; outputPreview.canvas.width=0; outputPreview.canvas.height=0;
    const target = outputPreview.closeFocus;
    outputPreview.closeFocus = null;
    const fallback = document.getElementById('btn-preview');
    (target?.getClientRects().length ? target : fallback).focus({preventScroll:true});
});
for (const [id,save] of [['preview-save-pdf',exportPDF],['preview-save-jpg',exportJPGs]]) {
    document.getElementById(id).addEventListener('click',()=>{
        const plan=outputPreview.plan;
        if (!plan || outputPreview.error || plan.rosterWarning) return;
        if (plan.unframed && !window.confirm(`枠未設定の${plan.unframed}ページを除いて保存しますか？`)) return;
        outputPreview.dialog.close();
        void save(plan).finally(() => {
            if (state.pdfDoc === plan.pdfDoc && !document.querySelector('dialog[open]') &&
                    document.activeElement === document.body && loading.style.display !== 'flex') {
                document.getElementById('btn-preview').focus({preventScroll:true});
            }
        });
    });
}
